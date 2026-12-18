import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_BASE_URL = 'https://api.tech.ec.europa.eu/agrifood/api/oliveOil';
const MEMBER_STATES = ['ES', 'IT', 'EL', 'PT', 'FR'];
const HISTORY_START = Date.UTC(2022, 9, 1);
const OUTPUT_PATH = fileURLToPath(new URL('../data/olive-oil.json', import.meta.url));

async function fetchJson(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) {
        throw new Error(`Request failed (${response.status} ${response.statusText}): ${url}`);
    }
    return response.json();
}

function compactPriceRecords(records) {
    return records
        .filter(record => {
            const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(record.beginDate || '');
            if (!match) {
                throw new Error(`The API returned an invalid beginDate: ${record.beginDate}`);
            }

            const [, day, month, year] = match;
            return Date.UTC(Number(year), Number(month) - 1, Number(day)) >= HISTORY_START;
        })
        .map(({ memberStateCode, beginDate, price, unit, product, market }) => ({
            memberStateCode,
            beginDate,
            price,
            unit,
            product,
            market
        }));
}

async function main() {
    const [products, markets, countryPrices] = await Promise.all([
        fetchJson(`${API_BASE_URL}/products`),
        fetchJson(`${API_BASE_URL}/markets`),
        Promise.all(MEMBER_STATES.map(async memberStateCode => {
            const params = new URLSearchParams({ memberStateCodes: memberStateCode });
            const prices = await fetchJson(`${API_BASE_URL}/prices?${params}`);
            if (!Array.isArray(prices)) {
                throw new Error(`The API returned an invalid price list for ${memberStateCode}.`);
            }
            return prices;
        }))
    ]);

    if (!Array.isArray(products) || !Array.isArray(markets)) {
        throw new Error('The API returned invalid product or market metadata.');
    }

    const prices = compactPriceRecords(countryPrices.flat());
    const snapshot = {
        updatedAt: new Date().toISOString(),
        products,
        markets,
        prices
    };

    await mkdir(dirname(OUTPUT_PATH), { recursive: true });
    const temporaryPath = `${OUTPUT_PATH}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(snapshot)}\n`, 'utf8');
    await rename(temporaryPath, OUTPUT_PATH);

    console.log(
        `Wrote ${prices.length} price records, ${products.length} products, ` +
        `${markets.length} markets to ${OUTPUT_PATH}`
    );
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
