import { gotScraping } from 'got-scraping';
import * as cheerio from 'cheerio';
import { normalizeAuction, classifyPropertyType } from '../lib/schema.js';

const BASE_URL = 'https://www.openbareverkopen.nl';

function parseEurAmount(text) {
    if (!text) return null;
    // Dutch format: "€ 123.456,78" (dot thousand, comma decimal)
    const cleaned = text.replace(/[€\s\u00A0]|EUR/gi, '').replace(/\.(?=\d{3})/g, '').replace(',', '.');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? Math.round(num) : null;
}

function parseDutchDate(text) {
    if (!text) return null;
    // "15-03-2026 10:00" or "15 maart 2026"
    const months = {
        januari:1, februari:2, maart:3, april:4, mei:5, juni:6,
        juli:7, augustus:8, september:9, oktober:10, november:11, december:12,
    };
    let m = text.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (m) {
        const [, d, mo, y, hh = '00', mm = '00'] = m;
        return new Date(`${y}-${mo.padStart(2,'0')}-${d.padStart(2,'0')}T${hh.padStart(2,'0')}:${mm}:00`).toISOString();
    }
    m = text.match(/(\d{1,2})\s+(\w+)\s+(\d{4})/);
    if (m) {
        const [, d, month, y] = m;
        const mo = months[month.toLowerCase()];
        if (mo) return new Date(`${y}-${String(mo).padStart(2,'0')}-${d.padStart(2,'0')}T00:00:00`).toISOString();
    }
    return null;
}

async function fetchListPage(page, headers) {
    const url = `${BASE_URL}/veilingen?page=${page}`;
    const res = await gotScraping({ url, headers, timeout: { request: 30000 }, throwHttpErrors: false });
    return { status: res.statusCode, body: res.body, url };
}

function parseListPage(html) {
    const $ = cheerio.load(html);
    const items = [];

    $('.veiling, .veiling-item, article.veiling, .object').each((_, el) => {
        const $el = $(el);
        const title = $el.find('h2, h3, .titel').first().text().trim();
        const address = $el.find('.adres, .locatie').first().text().trim();
        const dateText = $el.find('.datum, time').first().text().trim();
        const priceText = $el.find('.prijs, .bedrag, .inzet').first().text().trim();
        const lotLinkRel = $el.find('a[href*="/veiling"], a[href*="/object"]').first().attr('href');

        if (!title) return;

        items.push({
            country: 'NL',
            source: 'openbareverkopen.nl',
            externalId: lotLinkRel ? (lotLinkRel.match(/(\d+)/) || [])[1] : null,
            lotUrl: lotLinkRel ? (lotLinkRel.startsWith('http') ? lotLinkRel : BASE_URL + lotLinkRel) : null,
            authority: 'notarial',
            propertyType: classifyPropertyType(title),
            title,
            address: address || null,
            baseAuctionPrice: parseEurAmount(priceText),
            currency: 'EUR',
            auctionDate: parseDutchDate(dateText),
        });
    });
    return items;
}

export async function scrape({ filters = {}, logger = console } = {}) {
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36',
        'Accept-Language': 'nl-NL,nl;q=0.9,en;q=0.8',
    };
    const maxItems = filters.maxResults || 200;
    const all = [];

    for (let page = 1; page <= 30 && all.length < maxItems; page++) {
        logger.info?.(`[NL] Fetching page ${page}...`);
        try {
            const { status, body } = await fetchListPage(page, headers);
            if (status !== 200) { logger.warning?.(`[NL] page ${page}: HTTP ${status}`); break; }
            const items = parseListPage(body);
            logger.info?.(`[NL] page ${page}: ${items.length} items`);
            if (items.length === 0) break;
            for (const raw of items) {
                if (all.length >= maxItems) break;
                all.push(normalizeAuction(raw));
            }
            await new Promise(r => setTimeout(r, 1000));
        } catch (err) {
            logger.error?.(`[NL] page ${page} error: ${err.message}`); break;
        }
    }
    return all;
}
