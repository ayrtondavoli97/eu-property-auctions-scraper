import { gotScraping } from 'got-scraping';
import * as cheerio from 'cheerio';
import { normalizeAuction, classifyPropertyType } from '../lib/schema.js';

const BASE_URL = 'https://www.encheres-publiques.com';

function parseEurAmount(text) {
    if (!text) return null;
    // French format: "123 456,78 €" (space as thousand sep)
    const cleaned = text.replace(/[€\s\u00A0]|EUR/gi, '').replace(',', '.');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? Math.round(num) : null;
}

function parseFrenchDate(text) {
    if (!text) return null;
    // "15/03/2026 10h00" or "15 mars 2026"
    const months = {
        janvier:1, février:2, mars:3, avril:4, mai:5, juin:6,
        juillet:7, août:8, septembre:9, octobre:10, novembre:11, décembre:12,
    };
    let m = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2})h(\d{2})?)?/);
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
    // Real estate auctions filtered to "immobilier"
    const url = `${BASE_URL}/ventes/immobilier?page=${page}`;
    const res = await gotScraping({ url, headers, timeout: { request: 30000 }, throwHttpErrors: false });
    return { status: res.statusCode, body: res.body, url };
}

function parseListPage(html) {
    const $ = cheerio.load(html);
    const items = [];

    $('.vente-item, .vente, article.vente, .lot, .annonce').each((_, el) => {
        const $el = $(el);
        const title = $el.find('h2, h3, .titre').first().text().trim();
        const description = $el.find('.description, .descr, p.text').first().text().trim();
        const address = $el.find('.adresse, .lieu, .localisation').first().text().trim();
        const dateText = $el.find('.date-vente, .date, time').first().text().trim();
        const priceText = $el.find('.prix, .mise-a-prix, .montant').first().text().trim();
        const courtText = $el.find('.tribunal, .juridiction').first().text().trim();
        const lotLinkRel = $el.find('a[href*="/vente/"], a[href*="/lot/"]').first().attr('href');

        if (!title && !description) return;

        items.push({
            country: 'FR',
            source: 'encheres-publiques.com',
            externalId: lotLinkRel ? (lotLinkRel.match(/(\d+)/) || [])[1] : null,
            lotUrl: lotLinkRel ? (lotLinkRel.startsWith('http') ? lotLinkRel : BASE_URL + lotLinkRel) : null,
            court: courtText || null,
            authority: 'judicial',
            propertyType: classifyPropertyType(title + ' ' + description),
            title: title || null,
            description: description || null,
            address: address || null,
            baseAuctionPrice: parseEurAmount(priceText),
            currency: 'EUR',
            auctionDate: parseFrenchDate(dateText),
        });
    });
    return items;
}

export async function scrape({ filters = {}, logger = console } = {}) {
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
    };
    const maxItems = filters.maxResults || 200;
    const all = [];

    for (let page = 1; page <= 30 && all.length < maxItems; page++) {
        logger.info?.(`[FR] Fetching page ${page}...`);
        try {
            const { status, body } = await fetchListPage(page, headers);
            if (status !== 200) { logger.warning?.(`[FR] page ${page}: HTTP ${status}`); break; }
            const items = parseListPage(body);
            logger.info?.(`[FR] page ${page}: ${items.length} items`);
            if (items.length === 0) break;
            for (const raw of items) {
                if (all.length >= maxItems) break;
                all.push(normalizeAuction(raw));
            }
            await new Promise(r => setTimeout(r, 1000));
        } catch (err) {
            logger.error?.(`[FR] page ${page} error: ${err.message}`); break;
        }
    }
    return all;
}
