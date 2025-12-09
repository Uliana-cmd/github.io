const express = require('express');
const cors = require('cors');
const axios = require('axios');
const https = require('https');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// HTTPS-агент (только для тестирования)
const httpsAgent = new https.Agent({ rejectUnauthorized: false });

const axiosInstance = axios.create({
  httpsAgent,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Middleware
app.use(cors());
app.use(express.json());

// Обслуживание статических файлов из папки public
app.use(express.static(path.join(__dirname, 'public')));

// Корневой маршрут - отдаем HTML страницу из public
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Класс GigaChat Service
class GigaChatService {
  constructor() {
    this.clientId = process.env.GIGACHAT_CLIENT_ID;
    this.clientSecret = process.env.GIGACHAT_CLIENT_SECRET;
    this.accessToken = null;
    this.tokenExpires = null;

    console.log('🔧 Инициализация GIGACHAT сервиса...');
    console.log('   Client ID:', this.clientId ? '✓ Установлен' : '✗ Отсутствует');
    console.log('   Client Secret:', this.clientSecret ? `✓ Установлен (${this.clientSecret.length} символов)` : '✗ Отсутствует');

    this.mode = (this.clientId && this.clientSecret) ? 'gigachat' : 'smart-demo';
    console.log(`   Режим: ${this.mode}`);
  }

  async authenticate() {
    try {
      console.log('🔐 Выполняю OAuth аутентификацию...');

      const authString = `${this.clientId}:${this.clientSecret}`;
      const base64Auth = Buffer.from(authString).toString('base64');
      const rqUID = uuidv4();

      console.log('   Длина auth string:', authString.length);
      console.log('   Длина base64:', base64Auth.length);
      console.log('   RqUID:', rqUID);

      const response = await axiosInstance.post(
        'https://ngw.devices.sberbank.ru:9443/api/v2/oauth',
        'scope=GIGACHAT_API_PERS',
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Authorization': `Basic ${base64Auth}`,
            'Accept': 'application/json',
            'RqUID': rqUID
          },
          maxContentLength: Infinity,
          maxBodyLength: Infinity
        }
      );

      this.accessToken = response.data.access_token;
      this.tokenExpires = Date.now() + (response.data.expires_in * 1000);

      console.log('✅ OAuth аутентификация успешна!');
      console.log('   Токен получен, срок:', response.data.expires_in, 'секунд');
      return this.accessToken;
    } catch (error) {
      console.error('❌ Ошибка OAuth аутентификации:');
      if (error.response) {
        console.error('   Status:', error.response.status);
        console.error('   Error Code:', error.response.data?.code);
        console.error('   Message:', error.response.data?.message);
      } else {
        console.error('   Message:', error.message);
      }
      throw error;
    }
  }

  async ensureAuthenticated() {
    if (this.mode === 'gigachat') {
      if (!this.accessToken || Date.now() >= this.tokenExpires - 60000) {
        await this.authenticate();
      }
    }
  }

  async searchRecipes(query, searchType = 'ingredients') {
    console.log(`\n🔍 Поиск: "${query}" (${searchType})`);

    if (this.mode === 'gigachat') {
      try {
        console.log('🔄 Обращаюсь к GIGACHAT...');
        const recipes = await this.searchWithGigaChat(query, searchType);
        console.log('✅ GIGACHAT ответил успешно!');
        return recipes;
      } catch (error) {
        console.log('❌ Ошибка GIGACHAT:', error.message);
        console.log('🔄 Переключаюсь на умный демо-режим...');
        return this.generateSmartRecipes(query, searchType);
      }
    }

    console.log('🎯 Использую умный демо-режим...');
    return this.generateSmartRecipes(query, searchType);
  }

  async searchWithGigaChat(query, searchType) {
    await this.ensureAuthenticated();

    const prompt = this.createPrompt(query, searchType);

    console.log('📨 Отправляю запрос к GIGACHAT...');

    try {
      const response = await axiosInstance.post(
        'https://gigachat.devices.sberbank.ru/api/v1/chat/completions',
        {
          model: 'GigaChat',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.7,
          max_tokens: 2000
        },
        {
          headers: {
            'Authorization': `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json'
          }
        }
      );

      console.log('✅ Ответ от GIGACHAT получен');

      const aiResponse = response.data.choices[0].message.content;
      console.log('📝 Сырой ответ GIGACHAT:', aiResponse);

      const cleanedResponse = this.cleanJsonResponse(aiResponse);
      console.log('📝 Очищенный ответ:', cleanedResponse);

      try {
        // Валидация перед парсингом
        if (!cleanedResponse.startsWith('{') && !cleanedResponse.startsWith('[')) {
          throw new Error('Ответ не начинается с { или [');
        }

        const recipesData = JSON.parse(cleanedResponse);
        console.log(`📊 Получено рецептов: ${recipesData.recipes?.length || 0}`);
        return recipesData.recipes || this.generateSmartRecipes(query, searchType);
      } catch (parseError) {
        console.error('❌ Финальный сбой парсинга:', parseError.message);
        return this.generateSmartRecipes(query, searchType);
      }
    } catch (error) {
      console.error('❌ Ошибка запроса к GIGACHAT:');
      if (error.response) {
        console.error('   Status:', error.response.status);
        console.error('   Data:', error.response.data);
      }
      throw error;
    }
  }

  createPrompt(query, searchType) {
    if (searchType === 'ingredients') {
      return `
        Создай 5 кулинарных рецепта используя: ${query}. Верни ТОЛЬКО чистый JSON без комментариев, разметки или пояснений.
        
        Формат JSON:
        {
          "recipes": [
            {
              "id": 1,
              "title": "Название рецепта",
              "ingredients": ["ингредиент - количество"],
              "instructions": "Шаги приготовления через точку с запятой",
              "cookingTime": 30,
              "difficulty": "легко|средне|сложно"
            }
          ]
        }
        
        Важные правила:
        - Не используй \`\`\` или другие разметки.
        - Все строки бери в двойные кавычки.
        - Не добавляй комментарии или пояснения.
        - Верни только JSON.
      `;
    } else {
      return `
        Создай рецепт для: "${query}". Верни ТОЛЬКО чистый JSON без комментариев, разметки или пояснений.
        
        Формат JSON:
        {
          "recipes": [
            {
              "id": 1,
              "title": "${query}",
              "ingredients": ["ингредиент - количество"],
              "instructions": "Шаги приготовления через точку с запятой",
              "cookingTime": 30,
              "difficulty": "легко|средне|сложно"
            }
          ]
        }

        Важные правила:
        - Не используй \`\`\` или другие разметки.
        - Все строки бери в двойные кавычки.
        - Не добавляй комментарии или пояснения.
        - Верни только JSON.
      `;
    }
  }

  cleanJsonResponse(rawResponse) {
    // Удаляем Markdown-разметку
    let cleaned = rawResponse
      .replace(/```json|```js|```/g, '')
      .trim();

    // Удаляем комментарии типа // ... или /* ... */
    cleaned = cleaned
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');

    // Нормализуем пробелы и переносы
    cleaned = cleaned
      .replace(/\n/g, ' ')
      .replace(/\r/g, '')
      .replace(/\s+/g, ' ');

    // Исправляем кавычки для ключей (если пропущены)
    cleaned = cleaned.replace(/"(\w+)":/g, '"$1":');

    // Пытаемся закрыть незакрытые структуры
    const stack = [];
    const brackets = { '{': '}', '[': ']' };
    const closing = { '}': '{', ']': '[' };

    for (let i = 0; i < cleaned.length; i++) {
      const char = cleaned[i];
      if (char === '{' || char === '[') {
        stack.push(char);
      } else if (char === '}' || char === ']') {
        const last = stack.pop();
        if (!last || closing[char] !== last) {
          // Некорректная закрывающая скобка — удаляем её
          cleaned = cleaned.slice(0, i) + cleaned.slice(i + 1);
          i--;
        }
      }
    }

    // Достраиваем недостающие закрывающие скобки
    while (stack.length) {
      const last = stack.pop();
      cleaned += brackets[last];
    }

    // Убираем лишние запятые перед закрывающими скобками
    cleaned = cleaned
      .replace(/,\s*}/g, '}')
      .replace(/,\s*]/g, ']');

    return cleaned;
  }

  generateSmartRecipes(query, searchType) {
    const ingredients = this.extractIngredients(query);

    if (searchType === 'ingredients') {
      return this.generateFromIngredients(ingredients);
    } else {
      return this.generateFromTitle(query);
    }
  }

  extractIngredients(query) {
    return query
      .split(',')
      .map((ing) => ing.trim().toLowerCase())
      .filter((ing) => ing.length > 0)
      .slice(0, 5);
  }

  generateFromIngredients(ingredients) {
    const baseIngredient = ingredients[0] || 'продуктов';
    const secondaryIngredients = ingredients.slice(1);

    console.log(`🍳 Создаю рецепты с: ${baseIngredient} ${secondaryIngredients.length > 0 ? 'и ' + secondaryIngredients.join(', ') : ''}`);

    return [
      {
        id: 1,
        title: `🍳 ${this.capitalize(baseIngredient)} с гарниром`,
        ingredients: [
          `${this.capitalize(baseIngredient)} - 300г`,
          ...secondaryIngredients.map(ing => `${this.capitalize(ing)} - 150г`),
          'Лук репчатый - 1 шт',
          'Морковь - 1 шт',
          'Чеснок - 2 зубчика',
          'Соль - по вкусу',
          'Специи - для аромата',
          'Растительное масло - 2 ст.л.'
        ],
        instructions: `1. Подготовьте ${baseIngredient} — промойте и нарежьте. 2. Лук и морковь нарежьте кубиками и обжарьте до мягкости. 3. Добавьте ${baseIngredient} и обжаривайте 5–7 минут. 4. Добавьте ${secondaryIngredients.length > 0 ? secondaryIngredients.join(', ') : 'остальные ингредиенты'}. 5. Посолите, поперчите, добавьте специи. 6. Тушите под крышкой 15–20 минут до готовности. 7. Подавайте горячим с любимым гарниром.`,
        cookingTime: 25 + ingredients.length * 5,
        difficulty: ingredients.length > 2 ? 'средне' : 'легко'
      },
      {
        id: 2,
        title: `🥗 Салат "Свежий ${this.capitalize(baseIngredient)}"`,
        ingredients: [
          `${this.capitalize(baseIngredient)} - 200г`,
          ...secondaryIngredients.map(ing => `${this.capitalize(ing)} - 100г`),
          'Помидоры - 2 шт',
          'Огурцы - 1 шт',
          'Сладкий перец - 1 шт',
          'Зелень - пучок',
          'Оливковое масло - 2 ст.л.',
          'Лимонный сок - 1 ч.л.',
          'Соль, перец - по вкусу'
        ],
        instructions: `1. Тщательно вымойте все овощи и ${baseIngredient}. 2. ${this.capitalize(baseIngredient)} нарежьте тонкими ломтиками. 3. Овощи нарежьте произвольно. 4. Смешайте все ингредиенты в большой салатнице. 5. Приготовьте заправку из оливкового масла и лимонного сока. 6. Заправьте салат непосредственно перед подачей и украсьте зеленью.`,
        cookingTime: 15,
        difficulty: 'легко'
      }
    ];
  }

  generateFromTitle(title) {
    console.log(`📖 Создаю рецепт для: ${title}`);

    const dishTypes = {
      'паста': { type: 'паста', time: 20, difficulty: 'легко' },
      'салат': { type: 'салат', time: 15, difficulty: 'легко' },
      'суп': { type: 'суп', time: 40, difficulty: 'средне' },
      'куриц': { type: 'курица', time: 35, difficulty: 'средне' },
      'рыб': { type: 'рыба', time: 25, difficulty: 'средне' },
      'десерт': { type: 'десерт', time: 45, difficulty: 'сложно' }
    };

    const foundType = Object.keys(dishTypes).find(key =>
      title.toLowerCase().includes(key)
    );

    const dishInfo = dishTypes[foundType] || { type: 'блюдо', time: 30, difficulty: 'средне' };

    return [this.createDishRecipe(dishInfo.type, title, dishInfo.time, dishInfo.difficulty)];
  }

  createDishRecipe(dishType, originalTitle, time, difficulty) {
    const recipes = {
      'паста': {
        title: '🍝 Итальянская паста',
        ingredients: ['Спагетти - 400г', 'Помидоры - 3 шт', 'Чеснок - 3 зубчика', 'Базилик - пучок', 'Оливковое масло - 3 ст.л.', 'Соль - по вкусу', 'Пармезан - 50г'],
        instructions: '1. Спагетти отварите al dente. 2. Помидоры обдайте кипятком и снимите кожицу. 3. Чеснок обжарьте в оливковом масле. 4. Добавьте помидоры и тушите 10 минут. 5. Смешайте с пастой, добавьте базилик. 6. Посыпьте пармезаном и подавайте.'
      },
      'салат': {
        title: '🥗 Свежий салат',
        ingredients: ['Салатные листья - 200г', 'Помидоры черри - 150г', 'Огурцы - 2 шт', 'Оливки - 50г', 'Сыр фета - 100г', 'Оливковое масло - 2 ст.л.', 'Лимонный сок - 1 ст.л.'],
        instructions: '1. Салатные листья порвите руками. 2. Овощи нарежьте произвольно. 3. Смешайте все ингредиенты в салатнице. 4. Приготовьте заправку из масла и лимонного сока. 5. Заправьте салат перед подачей.'
      },
      'суп': {
        title: '🍲 Ароматный суп',
        ingredients: ['Картофель - 3 шт', 'Морковь - 1 шт', 'Лук репчатый - 1 шт', 'Вода - 2 л', 'Соль - по вкусу', 'Лавровый лист - 1 шт', 'Зелень - пучок'],
        instructions: '1. Нарежьте картофель кубиками, морковь и лук — соломкой. 2. В кипящую воду добавьте картофель. 3. Обжарьте лук и морковь до мягкости. 4. Добавьте зажарку в суп. 5. Варите 15–20 минут до готовности картофеля. 6. Добавьте лавровый лист и соль. 7. Перед подачей посыпьте зеленью.'
      },
      'курица': {
        title: '🍗 Сочная курица',
        ingredients: ['Куриное филе - 500г', 'Лук репчатый - 2 шт', 'Морковь - 1 шт', 'Растительное масло - 2 ст.л.', 'Соль, перец - по вкусу', 'Специи для курицы - 1 ч.л.'],
        instructions: '1. Куриное филе нарежьте кусочками. 2. Лук и морковь нарежьте полукольцами. 3. Обжарьте курицу до золотистой корочки. 4. Добавьте лук и морковь, жарьте 5–7 минут. 5. Посолите, поперчите, добавьте специи. 6. Тушите под крышкой 20–25 минут. 7. Подавайте с любимым гарниром.'
      },
      'рыба': {
        title: '🐟 Запечённая рыба',
        ingredients: ['Филе рыбы - 600г', 'Лимон - 1/2 шт', 'Оливковое масло - 2 ст.л.', 'Чеснок - 2 зубчика', 'Розмарин - 1 веточка', 'Соль, перец - по вкусу'],
        instructions: '1. Рыбу промойте и обсушите. 2. Натрите солью и перцем. 3. Сбрызните лимонным соком. 4. Выложите на противень, смазанный маслом. 5. Добавьте измельчённый чеснок и розмарин. 6. Запекайте при 200°C 20–25 минут. 7. Подавайте с овощами или картофелем.'
      },
      'десерт': {
        title: '🎂 Вкусный десерт',
        ingredients: ['Мука - 200г', 'Сахар - 150г', 'Яйца - 3 шт', 'Масло сливочное - 100г', 'Разрыхлитель - 1 ч.л.', 'Ванильный сахар - 1 пакетик', 'Ягоды или фрукты - для украшения'],
        instructions: '1. Разогрейте духовку до 180°C. 2. Взбейте яйца с сахаром до пышности. 3. Добавьте размягчённое масло и ванильный сахар. 4. Постепенно всыпьте муку с разрыхлителем. 5. Вылейте тесто в форму. 6. Выпекайте 30–35 минут. 7. Остудите и украсьте ягодами или фруктами.'
      },
      'блюдо': {
        title: '🍽️ Вкусное блюдо',
        ingredients: ['Основной ингредиент - 500г', 'Лук репчатый - 1 шт', 'Чеснок - 2 зубчика', 'Растительное масло - 2 ст.л.', 'Соль, перец - по вкусу', 'Специи - по вкусу'],
        instructions: '1. Подготовьте все ингредиенты. 2. Нарежьте основной ингредиент. 3. Обжарьте лук и чеснок до аромата. 4. Добавьте основной ингредиент и обжаривайте. 5. Посолите, поперчите, добавьте специи. 6. Готовьте до готовности. 7. Подавайте горячим.'
      }
    };

    const recipe = recipes[dishType] || recipes['блюдо'];

    return {
      id: 1,
      title: originalTitle || recipe.title,
      ingredients: recipe.ingredients,
      instructions: recipe.instructions,
      cookingTime: time,
      difficulty: difficulty
    };
  }

  capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }
}

// Экземпляр сервиса
const gigaChatService = new GigaChatService();

// Маршрутизация API
app.get('/api/recipes', async (req, res) => {
  const query = req.query.q;
  const searchType = req.query.type || 'ingredients';

  if (!query) {
    return res.status(400).json({ error: 'Параметр q обязателен' });
  }

  try {
    const recipes = await gigaChatService.searchRecipes(query, searchType);
    res.json({ recipes });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    mode: gigaChatService.mode,
    message: gigaChatService.mode === 'gigachat'
      ? 'GIGACHAT сервис работает в штатном режиме'
      : 'Умный генератор рецептов работает в демо-режиме'
  });
});

// Запуск сервера
app.listen(PORT, () => {
  console.log(`🚀 Сервер запущен на порту ${PORT}`);
  console.log(`👉 Главная страница: http://localhost:${PORT}/`);
  console.log(`👉 Проверьте здоровье сервиса: http://localhost:${PORT}/api/health`);
  console.log(`👉 Пример запроса рецептов: http://localhost:${PORT}/api/recipes?q=паста&type=ingredients`);
});