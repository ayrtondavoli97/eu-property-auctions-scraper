import { Actor, log } from 'apify';
import { computeScore } from './lib/scoring.js';

await Actor.init();

const input = await Actor.getInput() ?? {};
const {
    countries = ['IT','DE','ES'],
    propertyTypes = [],
    minBasePrice = 0,
    maxBasePrice = 0,
    maxResultsPerCountry = 200,
    enableScoring = true,
    proxyConfig,
} = input;

log.info('Input:', { countries, propertyTypes, minBasePrice, maxBasePrice, maxResultsPerCountry, enableScoring });

// Dynamic-load country scrapers (only ones requested)
const SCRAPERS = {
    IT: () => import('./scrapers/it.js'),
    DE: () => import('./scrapers/de.js'),
    ES: () => import('./scrapers/es.js'),
    FR: () => import('./scrapers/fr.js'),
    NL: () => import('./scrapers/nl.js'),
};

const stats = { total: 0, byCountry: {}, errors: [], filtered: 0, scored: 0 };

for (const country of countries) {
    const loader = SCRAPERS[country];
    if (!loader) { log.warning(`No scraper for country '${country}', skipping.`); continue; }
    log.info(`\n━━━ Starting ${country} scraper ━━━`);
    try {
        const { scrape } = await loader();
        const items = await scrape({
            filters: { maxResults: maxResultsPerCountry, propertyTypes, minBasePrice, maxBasePrice },
            proxyConfig,
            logger: log,
        });

        stats.byCountry[country] = items.length;
        log.info(`[${country}] scraped ${items.length} raw items`);

        // Apply filters
        for (let item of items) {
            // Property type filter
            if (propertyTypes.length > 0 && !propertyTypes.includes(item.propertyType)) {
                stats.filtered++; continue;
            }
            // Price filters
            if (minBasePrice > 0 && item.baseAuctionPrice && item.baseAuctionPrice < minBasePrice) {
                stats.filtered++; continue;
            }
            if (maxBasePrice > 0 && item.baseAuctionPrice && item.baseAuctionPrice > maxBasePrice) {
                stats.filtered++; continue;
            }

            // Scoring
            if (enableScoring) {
                const { score, reasons } = computeScore(item);
                item.scoringValue = score;
                item.scoringReasons = reasons;
                stats.scored++;
            }

            await Actor.pushData(item);
            stats.total++;
        }
    } catch (err) {
        log.exception(err, `Scraper ${country} failed`);
        stats.errors.push({ country, message: err.message });
    }
}

log.info('\n━━━ Final summary ━━━');
log.info(`Total saved: ${stats.total}`);
log.info(`By country: ${JSON.stringify(stats.byCountry)}`);
log.info(`Filtered out: ${stats.filtered}`);
log.info(`Scored: ${stats.scored}`);
if (stats.errors.length) log.warning(`Errors: ${JSON.stringify(stats.errors)}`);

await Actor.setValue('summary', stats);
await Actor.exit();
