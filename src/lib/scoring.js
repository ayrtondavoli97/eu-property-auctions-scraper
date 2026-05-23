// Investment attractiveness scoring (0-100)
// Higher = better deal

// Approximate market avg €/sqm by country (used as fallback when no regional data)
const COUNTRY_AVG_PRICE_PER_SQM = {
    IT: 2100, DE: 3400, ES: 1900, FR: 3100, NL: 4200,
};

// Regional adjustments - rough approximations, can be refined later
const REGION_PRICE_PER_SQM = {
    // Italy (€/sqm avg used market 2024)
    'lombardia': 2800, 'lazio': 2600, 'toscana': 2400, 'veneto': 1900,
    'emilia-romagna': 2100, 'piemonte': 1700, 'campania': 1900, 'sicilia': 1300,
    'puglia': 1300, 'sardegna': 1700, 'calabria': 900, 'molise': 900,
    // Germany
    'bayern': 4500, 'baden-württemberg': 4000, 'hessen': 3700, 'hamburg': 5500,
    'berlin': 4800, 'nordrhein-westfalen': 2700, 'sachsen': 2200, 'thüringen': 1800,
    // Spain
    'madrid': 3300, 'catalunya': 2800, 'baleares': 3500, 'andalucía': 1800,
    'valencia': 1900, 'galicia': 1500, 'castilla y león': 1200, 'extremadura': 900,
    // France
    'île-de-france': 6000, 'provence-alpes-côte d\'azur': 4500, 'rhône-alpes': 3500,
    'aquitaine': 3000, 'occitanie': 2800,
    // Netherlands
    'noord-holland': 5500, 'zuid-holland': 4500, 'utrecht': 5200, 'noord-brabant': 3600,
};

export function computeScore(auction) {
    let score = 50; // start neutral
    const reasons = [];

    // 1) Price discount vs regional avg (max ±30 points)
    if (auction.baseAuctionPrice && auction.surfaceSqm && auction.surfaceSqm > 5) {
        const ppsqm = auction.baseAuctionPrice / auction.surfaceSqm;
        const regionKey = (auction.region || '').toLowerCase();
        const avg = REGION_PRICE_PER_SQM[regionKey] || COUNTRY_AVG_PRICE_PER_SQM[auction.country] || 2500;
        const discount = (avg - ppsqm) / avg; // positive = cheaper than market
        const pricePoints = Math.max(-30, Math.min(30, discount * 40));
        score += pricePoints;
        if (discount > 0.4) reasons.push(`heavy discount vs avg (${Math.round(discount*100)}%)`);
        else if (discount > 0.2) reasons.push(`good discount vs avg (${Math.round(discount*100)}%)`);
        else if (discount < -0.2) reasons.push(`above market price`);
    }

    // 2) Time to auction (urgency premium / patience for due diligence) - max ±10
    if (auction.auctionDate) {
        const days = (new Date(auction.auctionDate) - new Date()) / (1000 * 60 * 60 * 24);
        if (days >= 30 && days <= 90) { score += 10; reasons.push('comfortable due diligence window'); }
        else if (days >= 14 && days < 30) { score += 5; }
        else if (days < 7 && days > 0) { score -= 5; reasons.push('very tight deadline'); }
        else if (days < 0) { score -= 15; reasons.push('auction already passed'); }
    }

    // 3) Property type preference - residential is most liquid market
    const typeBonus = { residential: 5, commercial: 3, land: -2, industrial: -3, garage: -5, other: 0 };
    score += typeBonus[auction.propertyType] ?? 0;

    // 4) Has surface measurement (data quality indicator) - max +5
    if (auction.surfaceSqm) score += 5;

    // 5) Has detailed address - max +3
    if (auction.address && auction.address.length > 15) score += 3;

    score = Math.max(0, Math.min(100, Math.round(score)));
    return { score, reasons };
}
