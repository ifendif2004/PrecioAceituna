(() => {
    const CONFIG = {
        STORAGE_KEY: 'oliveprice_data',
        UPDATE_INTERVAL_HOURS: 24,
        DEFAULT_DAYS: 90, // Defecto: 3 meses para ver tendencia
        API: {
            BASE_URL: 'https://ec.europa.eu/agrifood/api/oliveOil/prices',
            METADATA_URL: 'https://ec.europa.eu/agrifood/api/oliveOil',
            CURRENT: {
                memberState: 'ES',
                product: 'Extra virgin olive oil (up to 0.8%)',
                market: 'Average national price',
                year: 'latest'
            }
        },
        COUNTRY_COLORS: {
            'ES': '#5C6B4F', // Verde Oliva (Principal)
            'IT': '#D4A35D', // Oro/Aceite
            'EL': '#4A90E2', // Azul (Grecia)
            'PT': '#E57373', // Rojo suave
            'FR': '#9B59B6', // Púrpura
            'MEDIA': '#2C3E2D' // Oscuro para la media
        },
        // Proxies CORS para evitar bloqueo del navegador
        CORS_PROXIES: [
            'https://corsproxy.io/?',
            'https://api.allorigins.win/raw?url='
        ]
    };

    // Se ha eliminado el MOCK_DATA para asegurar que todos los datos sean reales.

    // MOCK_DATA eliminado.

    // ==========================================================================
    // Gestión de Datos y LocalStorage
    // ==========================================================================

    const APIService = {
        /**
         * Obtener precios de la API de la UE
         */
        async fetchPrices(filters = {}) {
            const { memberState, product, market } = filters;

            // ESTRATEGIA: Si es 'ALL', verificar caché individual de cada país
            // Solo hacer peticiones API para países sin caché válida
            if (memberState === 'ALL') {
                const countries = ['ES', 'IT', 'EL', 'PT', 'FR'];
                // console.log('Modo Comparativo: Verificando caché para:', countries);

                try {
                    const allResults = [];
                    const countriesNeedingFetch = [];

                    // Verificar caché individual de cada país
                    for (const code of countries) {
                        const countryFilters = { ...filters, memberState: code, market: 'Average national price' };
                        const cached = DataManager.getData(countryFilters);

                        if (cached && DataManager.isDataFresh(countryFilters)) {
                            // console.log(`  ✓ Using cache for ${code}`);
                            allResults.push(cached.history);
                        } else {
                            // console.log(`  ⟳ Need to fetch ${code} from API`);
                            countriesNeedingFetch.push(countryFilters);
                        }
                    }

                    // Solo hacer peticiones para países sin caché válida
                    if (countriesNeedingFetch.length > 0) {
                        // console.log(`Fetching ${countriesNeedingFetch.length} countries from API...`);
                        const promises = countriesNeedingFetch.map(f => this.fetchSingleCountry(f));
                        const freshData = await Promise.all(promises);

                        // Guardar cada país en caché individual y añadir a resultados
                        freshData.forEach((data, idx) => {
                            if (data && data.length > 0) {
                                const countryFilters = countriesNeedingFetch[idx];
                                // Guardar en caché individual
                                DataManager.saveData({
                                    lastUpdate: new Date().toISOString(),
                                    currentPrice: data[data.length - 1].price,
                                    history: data,
                                    source: 'official',
                                    filters: countryFilters
                                });
                                allResults.push(data);
                            }
                        });
                    }

                    // Combinar todos los resultados (de caché + API)
                    const combinedData = allResults.flat().filter(item => item !== null);

                    if (combinedData.length === 0) throw new Error('No data found for any country');

                    return combinedData;

                } catch (e) {
                    console.error('Error en carga paralela:', e);
                    throw e;
                }
            }

            return this.fetchSingleCountry(filters);
        },

        /**
         * Petición individual a la API (Lógica original extraída)
         */
        async fetchSingleCountry(filters) {
            const { memberState, product, market } = filters;
            const params = new URLSearchParams();

            params.append('memberStateCodes', memberState);
            params.append('products', product);
            params.append('markets', market);

            const apiUrl = `${CONFIG.API.BASE_URL}?${params.toString()}`;

            for (const proxy of CONFIG.CORS_PROXIES) {
                try {
                    // console.log(`Fetching ${memberState}...`); // Reducir ruido
                    const proxyUrl = `${proxy}${encodeURIComponent(apiUrl)}`;
                    const response = await fetch(proxyUrl);

                    if (!response.ok) throw new Error(`Status ${response.status}`);

                    const data = await response.json();
                    if (!Array.isArray(data) || data.length === 0) return [];

                    return this.processData(data, memberState); // Pasamos memberState para asegurar contexto
                } catch (error) {
                    // console.warn(`Error fetching ${memberState}:`, error.message);
                }
            }
            return []; // Retornar vacío si fallan todos los proxies para este país
        },

        /**
         * Procesar datos crudos de la API
         * Transforma precios de €/100kg a €/kg
         * Filtra solo aceite virgen extra con precio medio nacional
         */
        processData(rawData, forcedMemberState = null) {
            // En modo "ALL" (comparativa), forcedMemberState viene null porque rawData trae varios países.
            // En modo individual, forcedMemberState asegura que filtramos bien si la API devuelve basura.

            // Filtrar y normalizar
            const dataToProcess = rawData.filter(item => {
                // Validar producto
                if (item.product !== CONFIG.API.CURRENT.product) return false;

                // Validar mercado: filtrar por el mercado seleccionado
                // En modo comparativa (ALL), forzamos 'Average national price' para consistencia
                const targetMarket = forcedMemberState
                    ? CONFIG.API.CURRENT.market
                    : 'Average national price';
                if (item.market !== targetMarket) return false;

                return true;
            });

            const history = dataToProcess.map(item => {
                const parts = item.beginDate.split('/');
                if (parts.length !== 3) return null;
                const [day, month, year] = parts;
                const date = `${year}-${month}-${day}`;

                let priceValue = 0;
                if (item.price) {
                    const priceStr = item.price.toString().replace('€', '').replace(',', '.').trim();
                    priceValue = parseFloat(priceStr) || 0;
                }
                const pricePerKg = priceValue / 100;

                return {
                    date: date,
                    price: parseFloat(pricePerKg.toFixed(2)),
                    market: item.market,
                    memberState: item.memberStateCode, // Usar el código que viene de la API
                    originalUnit: item.unit
                };
            }).filter(item => item !== null && item.price > 0);

            // Deduplicar: Una entrada por fecha y país
            const uniqueByDateAndCountry = [];
            const seen = new Set();

            // Ordenar primero para procesar en orden y luego revertir o mantener
            history.sort((a, b) => new Date(a.date) - new Date(b.date));

            for (const item of history) {
                const key = `${item.date}_${item.memberState}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    uniqueByDateAndCountry.push(item);
                }
            }

            // Si estamos forzando un país (single request), filtramos por si acaso
            if (forcedMemberState) {
                return uniqueByDateAndCountry.filter(i => i.memberState === forcedMemberState);
            }

            return uniqueByDateAndCountry;
        },

        /**
         * Obtener listas de metadatos (Productos, Mercados)
         */
        async fetchMetadata(type) {
            const url = `${CONFIG.API.METADATA_URL}/${type}`;

            for (const proxy of CONFIG.CORS_PROXIES) {
                try {
                    const proxyUrl = `${proxy}${encodeURIComponent(url)}`;
                    const response = await fetch(proxyUrl);
                    if (response.ok) return await response.json();
                } catch (e) {
                    console.warn(`Error fetching metadata ${type} with proxy ${proxy}:`, e.message);
                }
            }
            return null;
        }
    };

    const DataManager = {
        /**
         * Obtener datos del localStorage
         */
        /**
         * Generar clave de cache basada en filtros
         * NOTA: No incluimos 'year' porque la API devuelve todo el historial disponible
         * independientemente del año solicitado. El filtrado por año se realiza en el frontend.
         */
        getCacheKey(filters) {
            // Asegurar que el filtro tenga todos los campos relevantes
            const f = filters || CONFIG.API.CURRENT;
            return `${f.memberState}_${f.product}_${f.market}`.replace(/\s+/g, '').replace(/[^a-zA-Z0-9_-]/g, '');
        },

        /**
         * Obtener datos del localStorage
         */
        getData(filters = null) {
            const stored = localStorage.getItem(CONFIG.STORAGE_KEY);
            if (stored) {
                try {
                    const cache = JSON.parse(stored);
                    // Si es el formato antiguo (sin claves), migrar o ignorar
                    if (cache.lastUpdate && !cache.entries) {
                        return null; // Forzar recarga para migrar a nueva estructura
                    }

                    // Buscar entrada por clave específica o usar CONFIG.API.CURRENT
                    const targetFilters = filters || CONFIG.API.CURRENT;
                    const key = this.getCacheKey(targetFilters);
                    return cache.entries ? cache.entries[key] : null;
                } catch (e) {
                    console.error('Error parsing stored data:', e);
                    return null;
                }
            }
            return null;
        },

        /**
         * Guardar datos en localStorage
         */
        saveData(newData) {
            // Obtener cache existente
            const stored = localStorage.getItem(CONFIG.STORAGE_KEY);
            let cache = { entries: {} };

            if (stored) {
                try {
                    const parsed = JSON.parse(stored);
                    if (parsed.entries) {
                        cache = parsed;
                    }
                } catch (e) {
                    // Si falla, reiniciamos cache
                }
            }

            // Generar clave para estos datos
            // Usamos los filtros dentro de newData para ser precisos
            const key = this.getCacheKey(newData.filters);

            // Guardar/Actualizar entrada
            cache.entries[key] = newData;

            localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(cache));
        },

        /**
         * Verificar si los datos están actualizados
         */
        isDataFresh(filters = null) {
            const data = this.getData(filters);
            // getData ya busca por la clave correcta de los filtros proporcionados
            if (!data || !data.lastUpdate) return false;

            const lastUpdate = new Date(data.lastUpdate);
            const now = new Date();
            const hoursDiff = (now - lastUpdate) / (1000 * 60 * 60);

            return hoursDiff < CONFIG.UPDATE_INTERVAL_HOURS;
        },

        /**
         * Sincronizar datos (simula llamada a API)
         */
        /**
         * Sincronizar datos (Intenta API -> Fallback Mock)
         */
        async syncData(customFilters = null) {
            try {
                const filters = customFilters || {
                    memberState: CONFIG.API.CURRENT.memberState,
                    product: CONFIG.API.CURRENT.product,
                    market: CONFIG.API.CURRENT.market,
                    year: CONFIG.API.CURRENT.year
                };

                // Si es 'latest', pedimos un rango generoso (1 año) para que incluya 
                // la actual campaña y tengamos datos para los botones del gráfico.
                if (filters.year === 'latest') {
                    const endDate = new Date();
                    const startDate = new Date();
                    startDate.setFullYear(endDate.getFullYear() - 1);
                    filters.startDate = startDate;
                    filters.endDate = endDate;
                }

                // console.log('Fetching fresh data from EU API with filters:', filters);
                const history = await APIService.fetchPrices(filters);

                if (history && history.length > 0) {
                    // Éxito con la API
                    const currentPrice = history[history.length - 1].price;

                    const data = {
                        lastUpdate: new Date().toISOString(),
                        currentPrice,
                        history,
                        source: 'official',
                        filters: filters
                    };

                    this.saveData(data);
                    return data;
                } else {
                    throw new Error('No se encontraron datos reales para esta selección.');
                }

            } catch (error) {
                console.error('API Error:', error.message);
                throw error; // No hay fallback a MOCK, lanzamos el error para que la UI lo maneje
            }
        },

        /**
         * Obtener datos (de cache o sincronizar si es necesario)
         */
        async getOrSync(filters = null, forceAPI = false) {
            const targetFilters = filters || CONFIG.API.CURRENT;

            // Si forceAPI es true, saltear caché e ir directo a la API
            if (forceAPI) {
                // console.log('Force refresh: Fetching from API...');
                return await this.syncData(targetFilters);
            }

            // Primero intentamos recuperar cache válida para ESTOS filtros
            if (this.isDataFresh(targetFilters)) {
                // console.log('✓ Using cached data for key:', this.getCacheKey(targetFilters));
                return this.getData(targetFilters);
            }

            // Si no hay cache fresca, sincronizamos
            // console.log('⟳ Cache miss or expired, fetching from API...');
            return await this.syncData(targetFilters);
        },

        /**
         * Filtrar historial por año
         * @param {Array} history - Array de objetos con histórico de precios
         * @param {string} year - Año a filtrar ('latest' o año específico como '2024')
         * @returns {Array} - Historial filtrado por el año seleccionado
         */
        filterHistoryByYear(history, year) {
            if (!history || history.length === 0) {
                return [];
            }

            if (!year || year === 'latest') {
                // 'latest' significa últimos 12 meses desde hoy
                const now = new Date();
                const oneYearAgo = new Date();
                oneYearAgo.setFullYear(now.getFullYear() - 1);

                return history.filter(item => {
                    const itemDate = new Date(item.date);
                    return itemDate >= oneYearAgo && itemDate <= now;
                });
            }

            // Caso: Año Agrícola "2022/2023" (De Octubre a Septiembre)
            if (year.includes('/')) {
                const [startYear, endYear] = year.split('/');
                // Año agrícola: 1 de Octubre del año inicial - 30 de Septiembre del año final
                const startDate = new Date(`${startYear}-10-01`);
                const endDate = new Date(`${endYear}-09-30`);

                return history.filter(item => {
                    const itemDate = new Date(item.date);
                    return itemDate >= startDate && itemDate <= endDate;
                });
            }

            // Fallback: Filtrar por año calendario específico (ej: "2024")
            return history.filter(item => {
                const itemDate = new Date(item.date);
                return itemDate.getFullYear().toString() === year;
            });
        }
    };

    // ==========================================================================
    // Gestión de Tema (Modo Oscuro)
    // ==========================================================================

    const ThemeManager = {
        STORAGE_KEY: 'oliveprice_theme',
        currentTheme: 'light',

        /**
         * Inicializar tema
         */
        init() {
            const saved = localStorage.getItem(this.STORAGE_KEY);
            if (saved) {
                this.currentTheme = saved;
            } else {
                // Respetar preferencia del sistema
                const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                this.currentTheme = prefersDark ? 'dark' : 'light';
            }
            this.apply(this.currentTheme);
            this.setupToggle();
        },

        /**
         * Aplicar tema al DOM
         */
        apply(theme) {
            this.currentTheme = theme;
            document.documentElement.setAttribute('data-theme', theme);
            this.updateIcon(theme);
        },

        /**
         * Actualizar icono del toggle
         */
        updateIcon(theme) {
            const icon = document.getElementById('theme-icon');
            if (icon) {
                icon.textContent = theme === 'dark' ? '☀️' : '🌙';
            }
        },

        /**
         * Alternar tema
         */
        toggle() {
            const newTheme = this.currentTheme === 'dark' ? 'light' : 'dark';
            this.apply(newTheme);
            localStorage.setItem(this.STORAGE_KEY, newTheme);
        },

        /**
         * Configurar event listener del botón
         */
        setupToggle() {
            const btn = document.getElementById('theme-toggle');
            if (btn) {
                btn.addEventListener('click', () => this.toggle());
            }
        }
    };

    // ==========================================================================
    // Gestión de la UI
    // ==========================================================================

    const UI = {
        elements: {},
        cache: {
            products: null,
            markets: null
        },

        /**
         * Inicializar referencias a elementos del DOM
         */
        init() {
            this.elements = {
                currentDate: document.getElementById('current-date'),
                currentPrice: document.getElementById('current-price'),
                priceLabel: document.querySelector('.price-card__label'),
                dataPeriodLabel: document.getElementById('data-period-label'), // Nuevo elemento
                variationContainer: document.getElementById('price-variation'),
                variationIcon: document.getElementById('variation-icon'),
                variationValue: document.getElementById('variation-value'),
                refreshBtn: document.getElementById('refresh-btn'),
                syncStatus: document.getElementById('sync-status'),
                lastSync: document.getElementById('last-sync'),
                minPrice: document.getElementById('min-price'),
                maxPrice: document.getElementById('max-price'),
                avgPrice: document.getElementById('avg-price'),
                chartCanvas: document.getElementById('price-chart'),
                dayButtons: document.querySelectorAll('.chart-section__btn'),
                sourceBadge: document.getElementById('data-source-badge'),
                // Selectores de filtros
                selectYear: document.getElementById('select-year'),
                selectState: document.getElementById('select-state'),
                selectProduct: document.getElementById('select-product'),
                selectMarket: document.getElementById('select-market')
            };
        },

        /**
         * Actualizar la fecha actual en el header
         */
        updateCurrentDate() {
            const options = {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            };
            const dateStr = new Date().toLocaleDateString('es-ES', options);
            // Capitalizar primera letra
            this.elements.currentDate.textContent = dateStr.charAt(0).toUpperCase() + dateStr.slice(1);
        },

        /**
         * Actualizar el precio actual
         */
        updatePrice(price, previousPrice) {
            this.elements.currentPrice.textContent = price.toFixed(2);

            // Calcular y mostrar variación
            const variation = previousPrice ? ((price - previousPrice) / previousPrice) * 100 : 0;
            const variationAbs = Math.abs(variation).toFixed(1);

            this.elements.variationValue.textContent = `${variation >= 0 ? '+' : '-'}${variationAbs}%`;

            // Actualizar etiqueta de comparación
            if (this.elements.variationContainer.querySelector('.price-card__variation-label')) {
                this.elements.variationContainer.querySelector('.price-card__variation-label').textContent = 'vs. semana anterior';
            }

            // Actualizar clase y icono según dirección
            this.elements.variationContainer.classList.remove(
                'price-card__variation--up',
                'price-card__variation--down',
                'price-card__variation--neutral'
            );

            if (variation > 0.1) {
                this.elements.variationContainer.classList.add('price-card__variation--up');
                this.elements.variationIcon.textContent = '📈';
            } else if (variation < -0.1) {
                this.elements.variationContainer.classList.add('price-card__variation--down');
                this.elements.variationIcon.textContent = '📉';
            } else {
                this.elements.variationContainer.classList.add('price-card__variation--neutral');
                this.elements.variationIcon.textContent = '➡️';
            }
        },

        /**
         * Actualizar estadísticas
         */
        updateStats(history) {
            const prices = history.map(item => item.price);
            const min = Math.min(...prices);
            const max = Math.max(...prices);
            const avg = prices.reduce((a, b) => a + b, 0) / prices.length;

            this.elements.minPrice.textContent = `${min.toFixed(2)}€`;
            this.elements.maxPrice.textContent = `${max.toFixed(2)}€`;
            this.elements.avgPrice.textContent = `${avg.toFixed(2)}€`;
        },

        /**
         * Actualizar última sincronización
         */
        updateLastSync(timestamp) {
            const date = new Date(timestamp);
            const options = {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit'
            };
            this.elements.lastSync.textContent = `Última sincronización: ${date.toLocaleDateString('es-ES', options)}`;
        },

        /**
         * Mostrar estado de carga
         */
        setLoading(isLoading) {
            if (isLoading) {
                this.elements.refreshBtn.classList.add('loading');
                this.elements.refreshBtn.disabled = true;

                // Limpiar datos visuales para evitar mostrar información obsoleta durante la carga
                this.elements.currentPrice.textContent = '---';
                this.elements.variationValue.textContent = '...';
                this.elements.variationIcon.textContent = '⏳';
                this.elements.variationContainer.className = 'price-card__variation price-card__variation--neutral';

                this.elements.minPrice.textContent = '---';
                this.elements.maxPrice.textContent = '---';
                this.elements.avgPrice.textContent = '---';

                if (this.elements.syncStatus) {
                    this.elements.syncStatus.innerHTML = '<span class="price-card__badge-dot" style="background:var(--color-warning)"></span> Cargando datos...';
                }

                // Deshabilitar combos
                this.elements.selectYear.disabled = true;
                this.elements.selectState.disabled = true;
                this.elements.selectProduct.disabled = true;
                this.elements.selectMarket.disabled = true;

                // Poner gráfico en estado de carga
                ChartManager.setLoading(true);
            } else {
                this.elements.refreshBtn.classList.remove('loading');
                this.elements.refreshBtn.disabled = false;
                // Habilitar combos
                this.elements.selectYear.disabled = false;
                this.elements.selectState.disabled = false;
                this.elements.selectProduct.disabled = false;
                // Mercado depende de si es comparativa o no
                this.elements.selectMarket.disabled = (CONFIG.API.CURRENT.memberState === 'ALL');

                ChartManager.setLoading(false);
            }
        },

        /**
         * Inicializar opciones de los filtros
         */
        async updateFilterOptions() {
            const selectedState = CONFIG.API.CURRENT.memberState;
            const isComparative = selectedState === 'ALL';

            // Bloquear mercado en modo comparativa (siempre usamos media nacional)
            this.elements.selectMarket.disabled = isComparative;
            if (isComparative) {
                this.elements.selectMarket.innerHTML = '<option value="Average national price">Comparativa Nacional</option>';
                CONFIG.API.CURRENT.market = 'Average national price';
            }

            // Cargar productos si no están en cache
            if (!this.cache.products) {
                this.cache.products = await APIService.fetchMetadata('products');
            }

            if (this.cache.products) {
                this.elements.selectProduct.innerHTML = this.cache.products.map(p =>
                    `<option value="${p}" ${p === CONFIG.API.CURRENT.product ? 'selected' : ''}>${p.split('(')[0].trim()}</option>`
                ).join('');
            }

            if (isComparative) return; // No cargamos mercados individuales si estamos en comparativa

            // Cargar mercados si no están en cache
            if (!this.cache.markets) {
                this.cache.markets = await APIService.fetchMetadata('markets');
            }

            if (this.cache.markets) {
                const filteredMarkets = this.cache.markets.filter(m => {
                    if (m === 'Average national price') return true;
                    return m.includes(`(${selectedState}`);
                });

                this.elements.selectMarket.innerHTML = filteredMarkets.map(m =>
                    `<option value="${m}" ${m === CONFIG.API.CURRENT.market ? 'selected' : ''}>${m.split('(')[0].trim()}</option>`
                ).join('');

                if (!filteredMarkets.includes(CONFIG.API.CURRENT.market)) {
                    CONFIG.API.CURRENT.market = 'Average national price';
                    this.elements.selectMarket.value = 'Average national price';
                }
            }
        }
    };

    // ==========================================================================
    // Gestión del Gráfico
    // ==========================================================================

    const ChartManager = {
        chart: null,
        currentDays: CONFIG.DEFAULT_DAYS,

        /**
         * Establecer estado de carga en el gráfico
         */
        setLoading(isLoading) {
            const container = UI.elements.chartCanvas.parentElement;

            if (isLoading) {
                container.classList.add('loading');

                // Si no existe el gráfico, inicializarlo vacío
                if (!this.chart) {
                    this.init([]);
                }

                // Asegurar que mostramos estado vacío
                if (this.chart) {
                    this.chart.data.labels = [];
                    this.chart.data.datasets = [{
                        label: 'Cargando datos...',
                        data: [],
                        borderColor: '#ccc',
                        borderDash: [5, 5],
                        backgroundColor: 'transparent'
                    }];
                    this.chart.update();
                }
            } else {
                container.classList.remove('loading');
            }
        },

        /**
         * Inicializar el gráfico
         */
        /**
         * Inicializar el gráfico
         */
        init(history) {
            const ctx = UI.elements.chartCanvas.getContext('2d');
            const isComparative = CONFIG.API.CURRENT.memberState === 'ALL';

            // Manejar caso de historial vacío
            if (!history || history.length === 0) {
                this.chart = new Chart(ctx, {
                    type: 'line',
                    data: {
                        labels: [],
                        datasets: [{
                            label: 'Sin datos',
                            data: [],
                            borderColor: '#ccc',
                            backgroundColor: 'transparent'
                        }]
                    },
                    options: this.getChartOptions(false)
                });
                return;
            }

            const { datasets, labels, filteredItems } = this.prepareData(history, this.currentDays);

            UI.updateStats(filteredItems);

            this.chart = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: labels,
                    datasets: datasets
                },
                options: this.getChartOptions(isComparative)
            });
        },

        /**
         * Obtener opciones de configuración del gráfico
         */
        getChartOptions(showLegend) {
            return {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    intersect: false,
                    mode: 'index'
                },
                plugins: {
                    legend: {
                        display: showLegend,
                        position: 'top',
                        labels: {
                            usePointStyle: true,
                            boxWidth: 8,
                            font: { size: 10 }
                        }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(44, 62, 45, 0.95)',
                        titleColor: '#fff',
                        bodyColor: '#fff',
                        padding: 12,
                        cornerRadius: 8,
                        titleFont: {
                            size: 12,
                            weight: '500'
                        },
                        bodyFont: {
                            size: 14,
                            weight: '700'
                        },
                        callbacks: {
                            label: function (context) {
                                return `${context.dataset.label}: ${context.parsed.y.toFixed(2)} €/kg`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: {
                            display: false
                        },
                        ticks: {
                            font: {
                                size: 11
                            },
                            color: '#5A6B5C'
                        }
                    },
                    y: {
                        grid: {
                            color: 'rgba(0, 0, 0, 0.05)'
                        },
                        ticks: {
                            font: {
                                size: 11
                            },
                            color: '#5A6B5C',
                            callback: function (value) {
                                return value.toFixed(2) + '€';
                            }
                        }
                    }
                }
            };
        },

        /**
         * Preparar datos para el gráfico (soporta múltiples países)
         */
        prepareData(history, days) {
            if (!history || history.length === 0) {
                return { labels: [], datasets: [], filteredItems: [] };
            }

            // --- NORMALIZACIÓN DE FECHAS ---
            // Alinear datos históricos con el periodo actual para mantener el eje X consistente
            // (Solicitado: "Siempre debería de mostrar los valores correspondientes a 'Ultimos datos'")
            const now = new Date();
            const cutoffDate = new Date(now);
            cutoffDate.setDate(now.getDate() - days);

            // Mapear historial a fechas normalizadas (proyectadas al año actual)
            const normalizedHistory = history.map(item => {
                const itemDate = new Date(item.date);

                // Crear fecha candidata preservando Día y Mes, pero usando año actual
                let normalizedDate = new Date(now.getFullYear(), itemDate.getMonth(), itemDate.getDate());

                // Si la fecha candidata es futura (ej: Hoy es Feb, dato es de Dic),
                // restamos un año para que caiga en la ventana de "últimos 12 meses"
                if (normalizedDate > now) {
                    normalizedDate.setFullYear(normalizedDate.getFullYear() - 1);
                }

                // Formatear a YYYY-MM-DD para consistencia con el resto de la app
                const year = normalizedDate.getFullYear();
                const month = String(normalizedDate.getMonth() + 1).padStart(2, '0');
                const day = String(normalizedDate.getDate()).padStart(2, '0');
                const normalizedDateStr = `${year}-${month}-${day}`;

                return {
                    ...item,
                    originalDate: item.date, // Guardamos la real por si acaso
                    date: normalizedDateStr, // Usamos la normalizada para el gráfico
                    _timestamp: normalizedDate.getTime()
                };
            });

            // Filtrar usando las fechas normalizadas
            const filtered = normalizedHistory.filter(item => item._timestamp >= cutoffDate.getTime());

            // Ordenar cronológicamente
            filtered.sort((a, b) => a._timestamp - b._timestamp);

            const finalData = filtered.length >= 2 ? filtered : (normalizedHistory.length > 0 ? normalizedHistory.slice(-10) : []);

            const isComparative = CONFIG.API.CURRENT.memberState === 'ALL';

            // Obtener etiquetas únicas de fecha (labels del eje X)
            const uniqueDates = [...new Set(finalData.map(item => item.date))].sort();
            const labels = uniqueDates.map(d => new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }));

            let datasets = [];

            if (isComparative) {
                // Agrupar por país
                const countriesFound = [...new Set(finalData.map(item => item.memberState))];

                datasets = countriesFound.map(code => {
                    const countryData = finalData.filter(item => item.memberState === code);
                    // Mapear precios a las fechas correspondientes (rellenar con null si falta)
                    const prices = uniqueDates.map(date => {
                        const match = countryData.find(item => item.date === date);
                        return match ? match.price : null;
                    });

                    return {
                        label: code, // Podríamos mapear a nombre completo si fuera necesario
                        data: prices,
                        borderColor: CONFIG.COUNTRY_COLORS[code] || '#999',
                        backgroundColor: 'transparent',
                        borderWidth: 2,
                        pointRadius: 2,
                        tension: 0.3,
                        spanGaps: true
                    };
                });
            } else {
                // Un solo país (modo normal)
                datasets = [{
                    label: 'Precio €/kg',
                    data: uniqueDates.map(date => {
                        const match = finalData.find(item => item.date === date);
                        return match ? match.price : null;
                    }),
                    borderColor: CONFIG.COUNTRY_COLORS[CONFIG.API.CURRENT.memberState] || '#5C6B4F',
                    backgroundColor: 'rgba(92, 107, 79, 0.1)',
                    borderWidth: 3,
                    fill: true,
                    tension: 0.4,
                    pointRadius: 4,
                    pointBackgroundColor: '#fff',
                    pointBorderWidth: 2
                }];
            }

            return {
                labels,
                datasets,
                filteredItems: finalData
            };
        },

        /**
         * Actualizar gráfico con nuevos datos/días
         */
        update(history, days = this.currentDays) {
            this.currentDays = days;
            const { labels, datasets, filteredItems } = this.prepareData(history, days);

            this.chart.data.labels = labels;
            this.chart.data.datasets = datasets;

            // Activar leyenda solo en comparativa
            this.chart.options.plugins.legend.display = CONFIG.API.CURRENT.memberState === 'ALL';

            this.chart.update('none'); // Update sin animación para evitar saltos raros en comparativa
            UI.updateStats(filteredItems);
        }
    };

    // ==========================================================================
    // Controlador Principal
    // ==========================================================================

    const App = {
        data: null,

        /**
         * Inicializar la aplicación
         */
        async init() {
            ThemeManager.init();
            UI.init();
            UI.updateCurrentDate();

            // Cargar datos
            await this.loadData();

            // Configurar eventos
            this.setupEventListeners();
        },

        /**
         * Cargar y mostrar datos
         */
        async loadData() {
            UI.setLoading(true);

            try {
                await UI.updateFilterOptions();
                this.data = await DataManager.getOrSync(CONFIG.API.CURRENT, false);

                if (this.data.filters) {
                    CONFIG.API.CURRENT = { ...CONFIG.API.CURRENT, ...this.data.filters };
                    UI.elements.selectYear.value = CONFIG.API.CURRENT.year;
                    UI.elements.selectState.value = CONFIG.API.CURRENT.memberState;
                    UI.elements.selectProduct.value = CONFIG.API.CURRENT.product;
                    UI.elements.selectMarket.value = CONFIG.API.CURRENT.market;
                }

                this.renderData();
            } catch (error) {
                console.error('Error loading data:', error);

                // Inicializar UI con valores predeterminados cuando no hay datos
                this.initializeEmptyState(error.message);
            } finally {
                UI.setLoading(false);
            }
        },

        /**
         * Renderizar datos en la UI
         */
        renderData() {
            const { history, lastUpdate } = this.data;

            // Filtrar historial por año seleccionado
            const filteredHistory = DataManager.filterHistoryByYear(
                history,
                CONFIG.API.CURRENT.year
            );

            // Si no hay datos para el año seleccionado, mostrar estado vacío
            if (filteredHistory.length === 0) {
                this.initializeEmptyState(`No hay datos disponibles para el año ${CONFIG.API.CURRENT.year}`);
                return;
            }

            // Recalcular precio actual basado en el último dato del rango filtrado
            const currentPrice = filteredHistory[filteredHistory.length - 1].price;
            const previousPrice = filteredHistory.length > 1
                ? filteredHistory[filteredHistory.length - 2].price
                : null;

            // Obtener fechas del dato actual (último del historial filtrado)
            const latestData = filteredHistory[filteredHistory.length - 1];
            if (latestData && latestData.date) {
                const dataDate = new Date(latestData.date);
                const endDate = new Date(dataDate);
                endDate.setDate(dataDate.getDate() + 6); // Semana completa

                const formatDate = d => d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

                // Actualizar etiqueta de periodo
                const syncBadge = document.getElementById('sync-status');
                if (syncBadge) {
                    syncBadge.innerHTML = `<span class="price-card__badge-dot"></span> Datos: ${formatDate(dataDate)} - ${formatDate(endDate)}`;
                }
            }

            UI.updatePrice(currentPrice, previousPrice);
            UI.updateLastSync(lastUpdate);

            // Actualizar badge de fuente
            if (UI.elements.sourceBadge) {
                const isOfficial = this.data.source === 'official';
                UI.elements.sourceBadge.textContent = isOfficial ? '✓ Datos Oficiales' : '⚠ Modo Simulado (Offline/API Down)';
                UI.elements.sourceBadge.style.color = isOfficial ? '#4a7c59' : '#d4a35d';
                UI.elements.sourceBadge.style.fontWeight = 'bold';
            }

            // Usar filteredHistory en lugar de history completo
            if (ChartManager.chart) {
                ChartManager.update(filteredHistory);
            } else {
                ChartManager.init(filteredHistory);
            }
        },

        /**
         * Inicializar estado vacío cuando no hay datos disponibles
         */
        initializeEmptyState(errorMessage) {
            // Limpiar datos en memoria para evitar residuos
            this.data = null;

            // Mostrar error visualmente
            const syncBadge = document.getElementById('sync-status');
            if (syncBadge) {
                syncBadge.innerHTML = `<span class="price-card__badge-dot" style="background:var(--color-error)"></span> ${errorMessage || 'Sin datos disponibles'}`;
            }

            // Inicializar precio a 0.00
            UI.elements.currentPrice.textContent = '0.00';

            // Resetear variación
            UI.elements.variationValue.textContent = '-';
            UI.elements.variationContainer.classList.remove(
                'price-card__variation--up',
                'price-card__variation--down',
                'price-card__variation--neutral'
            );
            UI.elements.variationIcon.textContent = '—';

            // Resetear estadísticas
            UI.elements.minPrice.textContent = '0.00€';
            UI.elements.maxPrice.textContent = '0.00€';
            UI.elements.avgPrice.textContent = '0.00€';

            // Actualizar última sincronización
            UI.elements.lastSync.textContent = 'No hay datos disponibles';

            // Limpiar o inicializar gráfico vacío
            if (ChartManager.chart) {
                ChartManager.chart.data.labels = [];
                ChartManager.chart.data.datasets = [{
                    label: 'Sin datos',
                    data: [],
                    borderColor: '#ccc',
                    backgroundColor: 'transparent'
                }];
                ChartManager.chart.update();
            } else {
                // Inicializar con gráfico vacío
                ChartManager.init([]);
            }

            // Actualizar badge de fuente
            if (UI.elements.sourceBadge) {
                UI.elements.sourceBadge.textContent = '⚠ Sin datos';
                UI.elements.sourceBadge.style.color = '#d4a35d';
                UI.elements.sourceBadge.style.fontWeight = 'bold';
            }
        },

        /**
         * Forzar sincronización
         * @param {boolean} forceAPI - Si true, ignora caché y va directo a API (botón refresh manual)
         *                             Si false, usa caché si existe (cambio de filtro)
         */
        async forceRefresh(forceAPI = false) {
            UI.setLoading(true);

            try {
                // forceAPI = true: Botón manual de refresh → siempre ir a la API
                // forceAPI = false: Cambio de filtro → usar caché si existe
                this.data = await DataManager.getOrSync(CONFIG.API.CURRENT, forceAPI);
                this.renderData();
            } catch (error) {
                console.error('Error refreshing data:', error);

                // Inicializar UI con valores predeterminados cuando no hay datos
                this.initializeEmptyState(error.message);
            } finally {
                UI.setLoading(false);
            }
        },

        /**
         * Configurar event listeners
         */
        setupEventListeners() {
            // Botón de actualizar - FORZAR llamada a API
            UI.elements.refreshBtn.addEventListener('click', () => {
                this.forceRefresh(true); // true = forzar API, ignorar caché
            });

            // Botones de días del gráfico
            UI.elements.dayButtons.forEach(btn => {
                btn.addEventListener('click', (e) => {
                    // Actualizar estado activo
                    UI.elements.dayButtons.forEach(b => b.classList.remove('chart-section__btn--active'));
                    e.target.classList.add('chart-section__btn--active');

                    // Validar si existen datos antes de intentar actualizar el gráfico
                    if (!this.data || !this.data.history) {
                        // Si no hay datos, no hacemos nada o podríamos mostrar un feedback
                        // console.log('No data available to filter by days');
                        return;
                    }

                    // Actualizar gráfico
                    const days = parseInt(e.target.dataset.days);

                    // Filtrar el historial por el año seleccionado actual antes de actualizar
                    // Esto evita que se muestren datos de años incorrectos (bug de "Empty State")
                    const filteredHistory = DataManager.filterHistoryByYear(
                        this.data.history,
                        CONFIG.API.CURRENT.year
                    );

                    ChartManager.update(filteredHistory, days);
                });
            });

            // Eventos de filtros
            const handleFilterChange = async (e) => {
                const param = e.target.id.replace('select-', '');
                const value = e.target.value;

                // Mapear id a propiedad de CONFIG
                const map = { 'year': 'year', 'state': 'memberState', 'product': 'product', 'market': 'market' };
                CONFIG.API.CURRENT[map[param]] = value;

                // Si cambió el estado, refrescar la lista de mercados primero
                if (param === 'state') {
                    // UX: Si se selecciona TODOS, forzar Mercado a 'Average national price'
                    if (value === 'ALL') {
                        CONFIG.API.CURRENT.market = 'Average national price';
                        UI.elements.selectMarket.value = 'Average national price';
                    }

                    await UI.updateFilterOptions();
                }

                // Forzar recarga con nuevos filtros (usar caché si existe)
                await this.forceRefresh(false); // false = usar caché si está disponible
            };

            UI.elements.selectYear.addEventListener('change', handleFilterChange);
            UI.elements.selectState.addEventListener('change', handleFilterChange);
            UI.elements.selectProduct.addEventListener('change', handleFilterChange);
            UI.elements.selectMarket.addEventListener('change', handleFilterChange);
        }
    };

    // ==========================================================================
    // Iniciar aplicación cuando el DOM esté listo
    // ==========================================================================

    document.addEventListener('DOMContentLoaded', () => {
        App.init();

        // Registrar Service Worker para PWA
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('sw.js')
                .then(registration => {
                    // console.log('ServiceWorker registration successful with scope: ', registration.scope);
                })
                .catch(err => {
                    // console.log('ServiceWorker registration failed: ', err);
                });
        }
    });

})();
