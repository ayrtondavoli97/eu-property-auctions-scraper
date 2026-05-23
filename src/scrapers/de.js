import { gotScraping } from 'got-scraping';
import * as cheerio from 'cheerio';
import { normalizeAuction, classifyPropertyType } from '../lib/schema.js';

const BASE_URL = 'https://www.zvg-portal.de';

// German federal states (Bundesländer) - search filter values
const BUNDESLAENDER = [
    { code: 'BW', name: 'Baden-Württemberg' },
    { code: 'BY', name: 'Bayern' },
    { code: 'BE', name: 'Berlin' },
    { code: 'BB', name: 'Brandenburg' },
    { code: 'HB', name: 'Bremen' },
    { code: 'HH', name: 'Hamburg' },
    { code: 'HE', name: 'Hessen' },
    { code: 'MV', name: 'Mecklenburg-Vorpommern' },
    { code: 'NI', name: 'Niedersachsen' },
    { code: 'NW', name: 'Nordrhein-Westfalen' },
    { code: 'RP', name: 'Rheinland-Pfalz' },
    { code: 'SL', name: 'Saarland' },
    { code: 'SN', name: 'Sachsen' },
    { code: 'ST', name: 'Sachsen-Anhalt' },
    { code: 'SH', name: 'Schleswig-Holstein' },
    { code: 'TH', name: 'Thüringen' },
];

function parseEurAmount(text) {
    if (!text) return null;
    // German format: "123.456,78 EUR" or "123.456,78 €"
    const cleaned = text.replace(/[€\s]|EUR/gi, '').replace(/\.(?=\d{3})/g, '').replace(',', '.');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? Math.round(num) : null;
}

function parseGermanDate(text) {
    if (!text) return null;
    // "15.03.2026 10:00" or "15.03.2026"
    const m = text.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!m) return null;
    const [, d, mo, y, hh = '00', mm = '00'] = m;
    return new Date(`${y}-${mo.padStart(2,'0')}-${d.padStart(2,'0')}T${hh.padStart(2,'0')}:${mm}:00`).toISOString();
}

async function fetchSearchResults(land, headers) {
    // The actual search URL pattern - filter by Bundesland
    // zvg-portal.de uses index.php with button=Termine suchen + POST/GET params
    const url = `${BASE_URL}/index.php?button=Termine+suchen&all=1&land_abk=${land.code}`;
    const res = await gotScraping({
        url, headers, timeout: { request: 30000 }, throwHttpErrors: false,
        followRedirect: true,
    });
    return { status: res.statusCode, body: res.body, url };
}

function parseSearchResults(html, landName) {
    const $ = cheerio.load(html);
    const items = [];

    // zvg-portal renders results in an HTML table. Each row = one auction.
    // The table typically has columns: Aktenzeichen, Amtsgericht, Objekt, Versteigerungstermin, Verkehrswert
    $('table tr').each((_, row) => {
        const cells = $(row).find('td');
        if (cells.length < 4) return; // skip header / non-data rows

        const aktenzeichen = $(cells[0]).text().trim();
        const amtsgericht = $(cells[1]).text().trim();
        const objektText = $(cells[2]).text().trim();
        const termin = $(cells[3]).text().trim();
        const verkehrswert = cells.length > 4 ? $(cells[4]).text().trim() : '';

        // Detail link
        const $detailLink = $(row).find('a[href*="zvg_id"]').first();
        const detailHref = $detailLink.attr('href');

        if (!aktenzeichen || !amtsgericht || !termin) return;

        items.push({
            country: 'DE',
            source: 'zvg-portal.de',
            externalId: aktenzeichen,
            lotUrl: detailHref ? (detailHref.startsWith('http') ? detailHref : `${BASE_URL}/${detailHref}`) : null,
            court: amtsgericht ? `Amtsgericht ${amtsgericht}` : null,
            caseNumber: aktenzeichen,
            authority: 'judicial',
            propertyType: classifyPropertyType(objektText),
            title: objektText,
            description: objektText,
            region: landName,
            baseAuctionPrice: parseEurAmount(verkehrswert),
            currency: 'EUR',
            auctionDate: parseGermanDate(termin),
        });
    });

    return items;
}

export async function scrape({ filters = {}, logger = console } = {}) {
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    };
    const maxItems = filters.maxResults || 200;
    const all = [];

    for (const land of BUNDESLAENDER) {
        if (all.length >= maxItems) break;
        logger.info?.(`[DE] Scanning ${land.name} (${land.code})...`);

        try {
            const { status, body } = await fetchSearchResults(land, headers);
            if (status !== 200) { logger.warning?.(`[DE] ${land.code}: HTTP ${status}`); continue; }

            const items = parseSearchResults(body, land.name);
            logger.info?.(`[DE] ${land.name}: ${items.length} items`);
            for (const raw of items) {
                if (all.length >= maxItems) break;
                all.push(normalizeAuction(raw));
            }
            await new Promise(r => setTimeout(r, 1000));
        } catch (err) {
            logger.error?.(`[DE] ${land.code} error: ${err.message}`);
        }
    }
    return all;
}
