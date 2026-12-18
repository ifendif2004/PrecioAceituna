# OlivePrice 🫒

OlivePrice es una aplicación web progresiva (PWA) diseñada para consultar el precio semanal de la aceituna en los principales estados miembros de la Unión Europea. Los datos se obtienen directamente de la API oficial de la Comisión Europea.

## Caracteristicas principaler

- **Visualización de Precios:** Consulta el precio medio semanal y su variación respecto a la semana anterior.
- **Gráficos Interactivos:** Evolución histórica del precio filtrable por periodos (1 semana, 1 mes, 3 meses, 6 meses).
- **Filtros Avanzados:** Filtra por Año, Estado, Producto y Mercado.
- **Modo Comparativo:** Compara los precios nacionales entre los principales productores de la UE (España, Italia, Grecia, Portugal, Francia).
- **PWA (Progressive Web App):** Instalable en dispositivos móviles y funcional sin conexión (cacheando los últimos datos consultados).
- **Interfaz Moderna:** Diseño responsive optimizado para dispositivos móviles con estética inspirada en el mundo del olivar.

## Tecnologías Utilizadas

- **HTML5 & CSS3:** Estructura semántica y diseño con variables CSS y metodología BEM.
- **JavaScript (ES6+):** Lógica moderna sin dependencias pesadas.
- **Chart.js:** Visualización de datos potente y ligera.
- **Service Workers:** Estrategias de caché para funcionamiento offline.
- **EU Agri-food Data API:** Fuente oficial de datos de la Comisión Europea.
- **GitHub Actions:** Actualiza diariamente el snapshot de datos publicado por GitHub Pages.

## Instalación Local

1. Clona este repositorio:
   ```bash
   git clone https://github.com/tu-usuario/PrecioAceituna.git
   ```
2. Usa un servidor local (como Live Server en VS Code); abrir `index.html` directamente no permite cargar el snapshot JSON.

## Fuente y actualización de datos

Los datos proceden de la [Comisión Europea (Agri-food Data Portal)](https://agridata.ec.europa.eu/). Como GitHub Pages es alojamiento estático y la API no habilita CORS para el navegador, la web lee `data/olive-oil.json`, un snapshot servido desde el mismo origen.

La GitHub Action **Update olive oil data** obtiene diariamente los precios de España, Italia, Grecia, Portugal y Francia, junto con los productos y mercados disponibles, y publica el sitio actualizado. También se puede iniciar manualmente desde la pestaña **Actions** de GitHub.

Para habilitar el despliegue, configura una vez **Settings → Pages → Build and deployment → Source → GitHub Actions**. La aplicación conserva el historial desde la campaña 2022/2023, que cubre los años disponibles en sus filtros.

---
Proyecto desarrollado como herramienta de consulta para el sector olivarero.
