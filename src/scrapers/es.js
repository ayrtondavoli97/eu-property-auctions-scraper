import { gotScraping } from 'got-scraping';
import * as cheerio from 'cheerio';
import { normalizeAuction, classifyPropertyType } from '../lib/schema.js';

const BASE_URL = 'https://subastas.boe.es';

// Spanish autonomous communities (used for region filter)
const COMUNIDADES = [
    'Andalucía','Aragón','Asturias','Baleares','Canarias','Cantabria','Castilla-La Mancha',
    'Castilla y León','Catalunya','Extremadura','Galicia','La Rioja','Madrid','Murcia',
    'Navarra','País Vasco','Valencia','Ceuta','Melilla',
];

function parseEurAmount(text) {
    if (!text) return null;
    // Spanish format: "123.456,78 €" - same as German basically
    const cleaned = text.replace(/[€\s]|EUR/gi, '').replace(/\.(?=\d{3})/g, '').replace(',', '.');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? Math.round(num) : null;
}

function parseSpanishDate(text) {
    if (!text) return null;
    // "15-03-2026 10:00" or "15/03/2026 10:00"
    const m = text.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!m) return null;
    const [, d, mo, y, hh = '00', mm = '00'] = m;
    return new Date(`${y}-${mo.padStart(2,'0')}-${d.padStart(2,'0')}T${hh.padStart(2,'0')}:${mm}:00`).toISOString();
}

async function fetchSearchPage(filters, page, headers) {
    // BOE search URL with filters
    // Real estate filter: campo=BIEN.TIPO&dato=BIENES INMUEBLES
    const params = new URLSearchParams({
        'campo[0]': 'SUBASTA.ESTADO', 'dato[0]': 'EJ', // estado: en curso (ongoing)
        'campo[1]': 'BIEN.TIPO',      'dato[1]': 'B',  // tipo: Inmueble
        'page_hits': '500',
        'sort_field[0]': 'SUBASTA.FECHA_FIN_YMD', 'sort_order[0]': 'asc',
        'accion': 'Buscar',
    });
    if (page > 0) params.set('page', String(page));

    const url = `${BASE_URL}/subastas_ava.php?${params}`;
    const res = await gotScraping({ url, headers, timeout: { request: 45000 }, throwHttpErrors: false });
    return { status: res.statusCode, body: res.body, url };
}

function parseListPage(html) {
    const $ = cheerio.load(html);
    const items = [];

    // BOE search results: <div class="contenido"><h4>...subastas...</h4><ul class="resultado-busqueda">...
    // Each result typically in <div class="resultado"> with bold field labels
    $('.resultado, li.resultado, article.resultado').each((_, el) => {
        const $el = $(el);
        const rawText = $el.text();

        // Extract Identificador (e.g., "SUB-JA-2026-00012345")
        const idMatch = rawText.match(/SUB-[A-Z]+-\d{4}-\d+/);
        const externalId = idMatch ? idMatch[0] : null;

        const $titleLink = $el.find('a[href*="ver_Detalle"], a[href*="idSub"]').first();
        const detailHref = $titleLink.attr('href');

        // Field extraction by label - BOE uses <strong>Label:</strong> Value structure
        function fieldByLabel(label) {
            const $label = $el.find('strong, b').filter((_,e) => $(e).text().trim().includes(label)).first();
            if (!$label.length) return null;
            // Value is the text node immediately after the label
            const next = $label[0].nextSibling;
            return next ? (next.data || '').trim() : null;
        }

        const valor = parseEurAmount(fieldByLabel('Valor de subasta') || fieldByLabel('Valor de tasación') || fieldByLabel('Valor'));
        const deposito = parseEurAmount(fieldByLabel('Tramos entre pujas') || fieldByLabel('Depósito') || fieldByLabel('Importe del depósito'));
        const fechaFin = parseSpanishDate(fieldByLabel('Fecha fin') || fieldByLabel('Fecha de fin'));
        const juzgado = (fieldByLabel('Autoridad gestora') || fieldByLabel('Juzgado') || '').trim();
        const localidad = (fieldByLabel('Localidad') || fieldByLabel('Localización') || '').trim();
        const provincia = (fieldByLabel('Provincia') || '').trim();
        const tipoBien = (fieldByLabel('Tipo de bien') || fieldByLabel('Categoría') || '').trim();

        const title = $titleLink.text().trim() || tipoBien;
        if (!title && !externalId) return;

        items.push({
            country: 'ES',
            source: 'subastas.boe.es',
            externalId,
            lotUrl: detailHref ? (detailHref.startsWith('http') ? detailHref : `${BASE_URL}/${detailHref}`) : null,
            court: juzgado || null,
            caseNumber: externalId,
            authority: 'judicial',
            propertyType: classifyPropertyType(tipoBien || title),
            title,
            description: tipoBien || null,
            city: localidad || null,
            region: provincia || null,
            baseAuctionPrice: valor,
            deposit: deposito,
            currency: 'EUR',
            deadlineForBids: fechaFin,
            auctionDate: fechaFin,
        });
    });

    return items;
}

export async function scrape({ filters = {}, logger = console } = {}) {
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    };
    const maxItems = filters.maxResults || 200;
    const all = [];
    let page = 0;

    while (all.length < maxItems && page < 50) {
        logger.info?.(`[ES] Fetching page ${page}...`);
        try {
            const { status, body } = await fetchSearchPage(filters, page, headers);
            if (status !== 200) { logger.warning?.(`[ES] page ${page}: HTTP ${status}`); break; }

            const items = parseListPage(body);
            logger.info?.(`[ES] page ${page}: ${items.length} items`);
            if (items.length === 0) break;

            for (const raw of items) {
                if (all.length >= maxItems) break;
                all.push(normalizeAuction(raw));
            }
            page++;
            await new Promise(r => setTimeout(r, 1000));
        } catch (err) {
            logger.error?.(`[ES] page ${page} error: ${err.message}`);
            break;
        }
    }
    return all;
}
