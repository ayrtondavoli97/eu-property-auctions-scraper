// Unified auction item schema across all EU countries
// Every country scraper MUST return objects matching this shape

export function normalizeAuction(raw) {
    return {
        // Core identity
        country: raw.country,                       // "IT","DE","ES","FR","NL"
        source: raw.source,                         // "astegiudiziarie.it", "zvg-portal.de", ...
        externalId: raw.externalId ?? null,         // platform-specific ID
        lotUrl: raw.lotUrl ?? null,                 // direct URL to the lot detail page

        // Court / authority
        court: raw.court ?? null,                   // Tribunale di X / Amtsgericht X / Juzgado de X
        caseNumber: raw.caseNumber ?? null,         // procedure number
        authority: raw.authority ?? 'judicial',     // judicial | tax | bankruptcy | notarial

        // Property
        propertyType: raw.propertyType ?? 'other',  // residential|commercial|industrial|land|garage|other
        title: raw.title ?? null,
        description: raw.description ?? null,
        address: raw.address ?? null,
        city: raw.city ?? null,
        region: raw.region ?? null,                 // Bundesland / Comunidad / Région / Regione
        postalCode: raw.postalCode ?? null,
        surfaceSqm: raw.surfaceSqm ?? null,
        rooms: raw.rooms ?? null,

        // Auction economics
        baseAuctionPrice: raw.baseAuctionPrice ?? null,  // prezzo base / Verkehrswert / valor de tasación
        currentBid: raw.currentBid ?? null,
        currency: raw.currency ?? 'EUR',
        deposit: raw.deposit ?? null,
        minIncrement: raw.minIncrement ?? null,

        // Dates
        auctionDate: raw.auctionDate ?? null,        // ISO 8601
        publishedAt: raw.publishedAt ?? null,
        deadlineForBids: raw.deadlineForBids ?? null,

        // Computed
        scoringValue: raw.scoringValue ?? null,      // 0-100 (filled by scoring engine)
        pricePerSqm: raw.surfaceSqm && raw.baseAuctionPrice
            ? Math.round(raw.baseAuctionPrice / raw.surfaceSqm) : null,

        // Metadata
        scrapedAt: new Date().toISOString(),
    };
}

export const PROPERTY_TYPE_MAP = {
    // Italian terms
    'appartamento': 'residential', 'abitazione': 'residential', 'villa': 'residential',
    'casa': 'residential', 'immobile residenziale': 'residential',
    'negozio': 'commercial', 'ufficio': 'commercial', 'locale commerciale': 'commercial',
    'capannone': 'industrial', 'opificio': 'industrial',
    'terreno': 'land', 'fondo': 'land',
    'box': 'garage', 'garage': 'garage', 'posto auto': 'garage',
    // German
    'wohnung': 'residential', 'einfamilienhaus': 'residential', 'mehrfamilienhaus': 'residential',
    'haus': 'residential', 'eigentumswohnung': 'residential',
    'gewerbe': 'commercial', 'büro': 'commercial', 'laden': 'commercial',
    'industrie': 'industrial', 'lagerhalle': 'industrial',
    'grundstück': 'land', 'acker': 'land',
    // Spanish
    'vivienda': 'residential', 'piso': 'residential', 'chalet': 'residential', 'casa': 'residential',
    'local comercial': 'commercial', 'oficina': 'commercial',
    'nave industrial': 'industrial',
    'solar': 'land', 'finca rústica': 'land', 'rústica': 'land', 'urbana': 'residential',
    'trastero': 'other',
    // French
    'appartement': 'residential', 'maison': 'residential', 'logement': 'residential',
    'local commercial': 'commercial', 'bureau': 'commercial',
    'terrain': 'land',
};

export function classifyPropertyType(text) {
    if (!text) return 'other';
    const t = text.toLowerCase();
    for (const [key, val] of Object.entries(PROPERTY_TYPE_MAP)) {
        if (t.includes(key)) return val;
    }
    return 'other';
}
