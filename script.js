// Проверяем статус API при загрузке
async function checkApiStatus() {
    try {
        const response = await fetch('/api/health');
        const data = await response.json();
        
        const statusElement = document.getElementById('apiStatus');
        if (data.status === 'ok') {
            statusElement.textContent = data.mode === 'gigachat' 
                ? ' GIGACHAT API' 
                : ' Демо-режим: Умный генератор рецептов';
            statusElement.className = 'status ' + (data.mode === 'gigachat' ? 'healthy' : 'demo');
        } else {
            statusElement.textContent = '❌ Ошибка подключения';
            statusElement.className = 'status checking';
        }
    } catch (error) {
        const statusElement = document.getElementById('apiStatus');
        statusElement.textContent = '❌ Сервер недоступен';
        statusElement.className = 'status checking';
    }
}

// Поиск рецептов
async function searchRecipes() {
    const query = document.getElementById('searchInput').value.trim();
    const searchType = document.querySelector('input[name="searchType"]:checked').value;
    
    if (!query) {
        alert('Пожалуйста, введите запрос для поиска');
        return;
    }

    showLoadingState();
    
    try {
        const response = await fetch(`/api/recipes?q=${encodeURIComponent(query)}&type=${searchType}`);
        
        if (!response.ok) {
            throw new Error('Ошибка сервера: ' + response.status);
        }
        
        const data = await response.json();
        displayRecipes(data.recipes);
    } catch (error) {
        console.error('Ошибка:', error);
        showErrorState('Не удалось загрузить рецепты. Проверьте подключение к серверу.');
    }
}

// Показать состояние загрузки
function showLoadingState() {
    document.getElementById('emptyState').classList.add('hidden');
    document.getElementById('recipeCarousel').innerHTML = '';
    document.getElementById('loadingState').classList.remove('hidden');
    document.getElementById('carouselCounter').textContent = '0/0';
}

// Показать ошибку
function showErrorState(message) {
    document.getElementById('loadingState').classList.add('hidden');
    document.getElementById('recipeCarousel').innerHTML = `
        <div class="error-state">
            <h3>❌ Ошибка</h3>
            <p>${message}</p>
        </div>
    `;
}

// Отображение рецептов
function displayRecipes(recipes) {
    document.getElementById('loadingState').classList.add('hidden');
    
    if (!recipes || recipes.length === 0) {
        document.getElementById('emptyState').classList.remove('hidden');
        document.getElementById('recipeCarousel').innerHTML = '';
        document.getElementById('carouselCounter').textContent = '0/0';
        return;
    }
    
    document.getElementById('emptyState').classList.add('hidden');
    
    const carousel = document.getElementById('recipeCarousel');
    carousel.innerHTML = '';
    
    recipes.forEach((recipe, index) => {
        const recipeCard = document.createElement('div');
        recipeCard.className = `recipe-card ${index === 0 ? 'active' : ''}`;
        recipeCard.innerHTML = `
            <div class="recipe-header">
                <h2 class="recipe-title">${recipe.title}</h2>
            </div>
            <div class="recipe-meta">
                <span class="meta-item"> ${recipe.cookingTime} мин</span>
                <span class="meta-item"> ${recipe.difficulty}</span>
            </div>
            <div class="ingredients-list">
                <h4> Ингредиенты:</h4>
                <ul>
                    ${recipe.ingredients.map(ing => `<li>${ing}</li>`).join('')}
                </ul>
            </div>
            <div class="instructions">
                <h4> Приготовление:</h4>
                <p>${recipe.instructions}</p>
            </div>
        `;
        carousel.appendChild(recipeCard);
    });
    
    updateCarouselCounter();
    setupCarouselControls();
}

// Управление каруселью
let currentRecipeIndex = 0;

function updateCarouselCounter() {
    const recipes = document.querySelectorAll('.recipe-card');
    document.getElementById('carouselCounter').textContent = `${currentRecipeIndex + 1}/${recipes.length}`;
    
    // Обновляем кнопки навигации
    document.getElementById('prevBtn').disabled = currentRecipeIndex === 0;
    document.getElementById('nextBtn').disabled = currentRecipeIndex === recipes.length - 1;
}

function setupCarouselControls() {
    const recipes = document.querySelectorAll('.recipe-card');
    
    document.getElementById('prevBtn').onclick = () => {
        if (currentRecipeIndex > 0) {
            recipes[currentRecipeIndex].classList.remove('active');
            currentRecipeIndex--;
            recipes[currentRecipeIndex].classList.add('active');
            updateCarouselCounter();
        }
    };
    
    document.getElementById('nextBtn').onclick = () => {
        if (currentRecipeIndex < recipes.length - 1) {
            recipes[currentRecipeIndex].classList.remove('active');
            currentRecipeIndex++;
            recipes[currentRecipeIndex].classList.add('active');
            updateCarouselCounter();
        }
    };
}

// Случайный рецепт
document.getElementById('randomRecipeBtn').onclick = () => {
    const randomIngredients = ['курица', 'картофель', 'морковь', 'лук', 'помидоры', 'рис', 'грибы'];
    const randomIngredient = randomIngredients[Math.floor(Math.random() * randomIngredients.length)];
    document.getElementById('searchInput').value = randomIngredient;
    searchRecipes();
};

// Применение фильтров
document.getElementById('applyFilters').onclick = () => {
    // Здесь можно добавить логику фильтрации
    alert('Фильтры применены!');
};

// Поиск по нажатию Enter
document.getElementById('searchInput').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        searchRecipes();
    }
});

// Поиск по клику на кнопку
document.getElementById('searchBtn').addEventListener('click', searchRecipes);

// Инициализация при загрузке страницы
document.addEventListener('DOMContentLoaded', () => {
    checkApiStatus();
});