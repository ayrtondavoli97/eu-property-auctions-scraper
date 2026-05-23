import { test } from 'node:test';
import assert from 'node:assert';
import { normalizeAuction, classifyPropertyType } from './lib/schema.js';
import { computeScore } from './lib/scoring.js';

test('normalizeAuction returns full shape with sensible defaults', () => {
    const out = normalizeAuction({
        country: 'IT', source: 'astegiudiziarie.it',
        title: 'Appartamento a Milano', baseAuctionPrice: 200000, surfaceSqm: 100,
        region: 'lombardia',
    });
    assert.strictEqual(out.country, 'IT');
    assert.strictEqual(out.propertyType, 'other');
    assert.strictEqual(out.currency, 'EUR');
    assert.strictEqual(out.pricePerSqm, 2000);
    assert.ok(out.scrapedAt);
});

test('classifyPropertyType handles IT/DE/ES/FR vocab', () => {
    assert.strictEqual(classifyPropertyType('Appartamento al primo piano'), 'residential');
    assert.strictEqual(classifyPropertyType('Einfamilienhaus mit Garten'), 'residential');
    assert.strictEqual(classifyPropertyType('Vivienda en Madrid'), 'residential');
    assert.strictEqual(classifyPropertyType('Maison à vendre'), 'residential');
    assert.strictEqual(classifyPropertyType('Capannone industriale'), 'industrial');
    assert.strictEqual(classifyPropertyType('Terreno agricolo'), 'land');
    assert.strictEqual(classifyPropertyType('Box auto coperto'), 'garage');
    assert.strictEqual(classifyPropertyType('Random gibberish'), 'other');
});

test('computeScore: heavy discount → high score', () => {
    // Milan apartment 100sqm @ €100k = €1000/sqm vs avg €2800 → ~64% discount
    const auction = normalizeAuction({
        country: 'IT', source: 'astegiudiziarie.it',
        title: 'Appartamento', baseAuctionPrice: 100000, surfaceSqm: 100,
        region: 'lombardia', propertyType: 'residential',
        auctionDate: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString(),
        address: 'Via Roma 12, 20121 Milano MI',
    });
    const { score, reasons } = computeScore(auction);
    assert.ok(score >= 80, `Expected score >= 80, got ${score}. Reasons: ${reasons.join(', ')}`);
});

test('computeScore: above-market → low score', () => {
    const auction = normalizeAuction({
        country: 'IT', source: 'astegiudiziarie.it',
        title: 'Appartamento', baseAuctionPrice: 500000, surfaceSqm: 100,
        region: 'calabria', propertyType: 'residential',
        auctionDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const { score } = computeScore(auction);
    assert.ok(score <= 35, `Expected score <= 35, got ${score}`);
});

test('computeScore: stays in [0,100] range', () => {
    for (let i = 0; i < 100; i++) {
        const a = normalizeAuction({
            country: 'IT', source: 'x',
            baseAuctionPrice: Math.random() * 1000000,
            surfaceSqm: Math.random() * 300,
            region: ['lombardia','calabria','bayern','andalucía'][i % 4],
            propertyType: ['residential','commercial','land','garage'][i % 4],
            auctionDate: new Date(Date.now() + (Math.random() - 0.5) * 365 * 24 * 3600 * 1000).toISOString(),
        });
        const { score } = computeScore(a);
        assert.ok(score >= 0 && score <= 100, `Score ${score} out of range`);
    }
});
