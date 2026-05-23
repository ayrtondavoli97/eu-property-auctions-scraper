import { gotScraping } from 'got-scraping';
import * as cheerio from 'cheerio';
import { normalizeAuction, classifyPropertyType } from '../lib/schema.js';

const BASE_URL = 'https://www.astegiudiziarie.it';

// Italian regions for slicing the dataset
const REGIONS = [
    'abruzzo','basilicata','calabria','campania','emilia-romagna','friuli-venezia-giulia',
    'lazio','liguria','lombardia','marche','molise','piemonte','puglia','sardegna',
    'sicilia','toscana','trentino-alto-adige','umbria','valle-d-aosta','veneto',
];

function parseEurAmount(text) {
    if (!text) return null;
    // Strip currency, normalize Italian thousand sep "." and decimal ","
    const cleaned = text.replace(/[€\s]/g, '').replace(/\.(?=\d{3})/g, '').replace(',', '.');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? Math.round(num) : null;
}

function parseItalianDate(text) {
    if (!text) return null;
    // e.g. "15/03/2026 10:00"
    const m = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!m) return null;
    const [, d, mo, y, hh = '00', mm = '00'] = m;
    return new Date(`${y}-${mo.padStart(2,'0')}-${d.padStart(2,'0')}T${hh.padStart(2,'0')}:${mm}:00`).toISOString();
}

async function fetchRegionPage(region, page, headers) {
    const url = `${BASE_URL}/Asta/RisultatiRicerca?Regione=${region}&pagina=${page}`;
    const res = await gotScraping({ url, headers, timeout: { request: 30000 }, throwHttpErrors: false });
    return { status: res.statusCode, body: res.body, url };
}

function parseListPage(html) {
    const $ = cheerio.load(html);
    const items = [];

    // astegiudiziarie.it uses a list of cards. Common selectors based on the site's public templates:
    $('.list-asta, .asta-item, article.asta, .card-asta').each((_, el) => {
        const $el = $(el);
        const title = $el.find('h2, h3, .titolo, .title').first().text().trim();
        const description = $el.find('.descrizione, .descr, p.summary').first().text().trim();
        const address = $el.find('.indirizzo, .address, .luogo').first().text().trim();
        const courtText = $el.find('.tribunale, .court').first().text().trim();
        const dateText = $el.find('.data-asta, .data, time').first().text().trim();
        const priceText = $el.find('.prezzo-base, .prezzo, .base').first().text().trim();
        const lotLinkRel = $el.find('a[href*="/Asta/"]').first().attr('href');

        if (!title && !description) return;

        items.push({
            country: 'IT',
            source: 'astegiudiziarie.it',
            externalId: lotLinkRel ? lotLinkRel.match(/(\d+)/)?.[1] : null,
            lotUrl: lotLinkRel ? (lotLinkRel.startsWith('http') ? lotLinkRel : BASE_URL + lotLinkRel) : null,
            court: courtText.replace(/^tribunale\s+(di\s+)?/i, '').trim() || null,
            authority: 'judicial',
            propertyType: classifyPropertyType(title + ' ' + description),
            title: title || null,
            description: description || null,
            address: address || null,
            baseAuctionPrice: parseEurAmount(priceText),
            currency: 'EUR',
            auctionDate: parseItalianDate(dateText),
        });
    });

    // Check for "no results" page
    const noResults = $('body').text().match(/nessun risultato|0 risultati/i);
    return { items, noResults: !!noResults };
}

export async function scrape({ filters = {}, logger = console } = {}) {
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36',
        'Accept-Language': 'it-IT,it;q=0.9',
    };
    const maxItems = filters.maxResults || 200;
    const all = [];

    for (const region of REGIONS) {
        if (all.length >= maxItems) break;
        logger.info?.(`[IT] Scanning ${region}...`);
        let page = 1;
        let consecutiveEmpty = 0;

        while (page <= 10 && all.length < maxItems) {
            try {
                const { status, body } = await fetchRegionPage(region, page, headers);
                if (status !== 200) { logger.warning?.(`[IT] ${region} p${page}: HTTP ${status}`); break; }

                const { items, noResults } = parseListPage(body);
                if (noResults || items.length === 0) {
                    consecutiveEmpty++;
                    if (consecutiveEmpty >= 2) break;
                } else {
                    consecutiveEmpty = 0;
                    for (const raw of items) {
                        if (all.length >= maxItems) break;
                        all.push(normalizeAuction({ ...raw, region: region.replace(/-/g,' ') }));
                    }
                }
                page++;
                await new Promise(r => setTimeout(r, 800));
            } catch (err) {
                logger.error?.(`[IT] ${region} p${page} error: ${err.message}`);
                break;
            }
        }
    }
    return all;
}
