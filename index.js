/* Train Workshop - in-game train type editor for Subway Builder.
 *
 * - Toolbar button (train icon) opens a draggable panel.
 * - Edit stats/costs/sizes/appearance of any train type (built-in or custom).
 * - Live warning when the longest train can't fit the longest platform.
 * - Speed units: km/h, mph or m/s (remembered).
 * - Small hint bubbles while editing ("this value resembles a ... train").
 * - Clone any type into a brand-new one; export/import setups as JSON.
 * - Everything is saved per-mod and re-applied each time a game starts.
 *
 * Console access: window.TrainWorkshop
 */
(function () {
    'use strict';

    const api = window.SubwayBuilderAPI;
    if (!api) {
        console.error('[Train Workshop] SubwayBuilderAPI not found');
        return;
    }

    // Capture mod context before any await so storage keeps working in event handlers.
    const store = api.storage.scoped();
    const { React, components } = api.utils;
    const h = React.createElement;
    const { useState, useEffect } = React;
    const Button = components && components.Button;

    // ---------------------------------------------------------------- helpers
    const BAD_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };
    const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
    const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
    const round = (x) => Math.round(x * 1000) / 1000;
    const fmt = (x) => String(Math.round(x * 10) / 10);
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const toast = (msg, type) => api.ui.showNotification(msg, type || 'info', 'Train Workshop');

    // Recursively drop keys that could poison prototypes before data goes anywhere else.
    function sanitize(v) {
        if (Array.isArray(v)) return v.map(sanitize);
        if (isObj(v)) {
            const out = {};
            for (const k of Object.keys(v)) if (!BAD_KEYS[k]) out[k] = sanitize(v[k]);
            return out;
        }
        return v;
    }
    function getPath(obj, path) {
        return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
    }
    function setPath(obj, path, value) {
        const keys = path.split('.');
        let o = obj;
        for (let i = 0; i < keys.length - 1; i++) {
            if (!isObj(o[keys[i]])) o[keys[i]] = {};
            o = o[keys[i]];
        }
        o[keys[keys.length - 1]] = value;
    }
    function deepMerge(target, src) {
        const out = isObj(target) ? target : {};
        for (const k of Object.keys(src || {})) {
            if (BAD_KEYS[k]) continue;
            if (isObj(src[k])) out[k] = deepMerge(isObj(out[k]) ? out[k] : {}, src[k]);
            else out[k] = clone(src[k]);
        }
        return out;
    }

    // ------------------------------------------------------------------ units
    const SPEED_UNITS = {
        kmh: { label: 'km/h', scale: 3.6 },
        mph: { label: 'mph', scale: 2.2369362920544 },
        ms: { label: 'm/s', scale: 1 },
    };
    const goodUnit = (u) => (SPEED_UNITS[u] ? u : 'kmh');
    const scaleOf = (f, unit) => (f.speed ? SPEED_UNITS[goodUnit(unit)].scale : 1);
    const unitOf = (f, unit) => (f.speed ? SPEED_UNITS[goodUnit(unit)].label : f.unit);

    // ------------------------------------------------------------ field table
    // Stored values are SI (m, m/s, ...). `speed` fields are shown in the chosen speed unit.
    // `min` is in stored (SI) units.
    const SECTIONS = [
        {
            title: 'Performance',
            fields: [
                { path: 'stats.maxSpeed', label: 'Max speed', speed: true, min: 1 },
                { path: 'stats.maxSpeedLocalStation', label: 'Station track speed', speed: true, optional: true, min: 1 },
                { path: 'stats.maxAcceleration', label: 'Acceleration', unit: 'm/s²', min: 0.05 },
                { path: 'stats.maxDeceleration', label: 'Braking', unit: 'm/s²', min: 0.05 },
                { path: 'stats.stopTimeSeconds', label: 'Station dwell', unit: 's' },
                { path: 'stats.tphLimit', label: 'Trains per hour limit', unit: 'tph', min: 1 },
            ],
        },
        {
            title: 'Capacity & train length',
            fields: [
                { path: 'stats.capacityPerCar', label: 'Riders per car', unit: '', min: 1 },
                { path: 'stats.carLength', label: 'Car length', unit: 'm', min: 1 },
                { path: 'stats.minCars', label: 'Min cars', unit: '', min: 1 },
                { path: 'stats.maxCars', label: 'Max cars', unit: '', min: 1 },
                { path: 'stats.carsPerCarSet', label: 'Cars bought at once', unit: '', min: 1 },
                { path: 'stats.defaultCars', label: 'Default cars on new routes', unit: '', optional: true, min: 1 },
            ],
        },
        {
            title: 'Track & station size',
            note: 'Track gauge itself is fixed by the game (1.435 m).',
            fields: [
                { path: 'stats.minStationLength', label: 'Min platform length', unit: 'm', min: 1 },
                { path: 'stats.maxStationLength', label: 'Max platform length', unit: 'm', min: 1 },
                { path: 'stats.trainWidth', label: 'Train body width', unit: 'm', min: 0.5 },
                { path: 'stats.parallelTrackSpacing', label: 'Gap between parallel tracks', unit: 'm', min: 0 },
                { path: 'stats.trackClearance', label: 'Side clearance', unit: 'm', min: 0 },
                { path: 'stats.minTurnRadius', label: 'Min turn radius', unit: 'm', min: 1 },
                { path: 'stats.minStationTurnRadius', label: 'Min station turn radius', unit: 'm', optional: true, min: 1 },
                { path: 'stats.maxSlopePercentage', label: 'Max slope', unit: '%', min: 0 },
            ],
        },
        {
            title: 'Costs',
            fields: [
                { path: 'stats.carCost', label: 'Cost per car', unit: '$' },
                { path: 'stats.baseTrackCost', label: 'Track cost per meter', unit: '$' },
                { path: 'stats.baseStationCost', label: 'Station cost', unit: '$' },
                { path: 'stats.trainOperationalCostPerHour', label: 'Train op. cost / hour', unit: '$' },
                { path: 'stats.carOperationalCostPerHour', label: 'Car op. cost / hour', unit: '$' },
                { path: 'stats.trackMaintenanceCostPerMeter', label: 'Track upkeep / m / day', unit: '$' },
                { path: 'stats.stationMaintenanceCostPerYear', label: 'Station upkeep / day', unit: '$' },
                { path: 'portalCost', label: 'Tunnel portal cost', unit: '$', optional: true },
                { path: 'rampCost', label: 'Ramp cost', unit: '$', optional: true },
            ],
        },
    ];
    const ALL_FIELDS = SECTIONS.reduce((a, s) => a.concat(s.fields), []);
    const FIELD_BY_PATH = {};
    ALL_FIELDS.forEach((f) => { FIELD_BY_PATH[f.path] = f; });
    const FLAGS = [
        { path: 'allowAtGradeRoadCrossing', label: 'Street running (tram style)' },
        { path: 'allowGradeCrossing', label: 'Grade crossings allowed' },
        { path: 'appearance.catenary', label: 'Draw overhead wire' },
        { path: 'invisible', label: 'Hide from pickers (reversible)' },
    ];

    // --------------------------------------------------- "what does this resemble" hints
    // Each row: [exclusive upper bound (stored units), label, real-world example]. Approximate on purpose.
    const SPEED_BANDS = [
        [13.9, 'slow streetcar / people mover', 'Airport shuttles and heritage streetcars crawl along at this pace.'],
        [19.5, 'city tram', 'Most street trams top out around 50-70 km/h.'],
        [25, 'metro / light rail', 'NYC subway cars max out near 88 km/h (55 mph).'],
        [33.4, 'fast metro / S-Bahn / RER', 'Suburban services such as the Munich S-Bahn run about 120 km/h.'],
        [45, 'commuter rail', 'US commuter rail is often held to 79 mph (127 km/h); the Elizabeth line runs ~145 km/h.'],
        [70, 'intercity express', 'Acela reaches 241 km/h (150 mph); most intercity trains sit at 160-230 km/h.'],
        [97.3, 'high-speed rail', 'TGV, Shinkansen and Chinese HSR cruise at roughly 250-350 km/h.'],
        [Infinity, 'maglev territory', "Shanghai's maglev ran at 431 km/h until 2021, when it was slowed to 300."],
    ];
    const ACCEL_BANDS = [
        [0.4, 'freight / heavy loco-hauled train', 'Very heavy trains launch this gently.'],
        [0.7, 'high-speed / intercity train', 'Fast intercity sets accelerate at roughly 0.5-0.7 m/s².'],
        [1.0, 'regional / commuter EMU', 'Typical electric multiple units sit around 0.7-1.0 m/s².'],
        [1.3, 'metro / light rail', 'NYC subway cars launch at about 1.1 m/s² (2.5 mph/s).'],
        [1.6, 'brisk modern metro / tram', 'Standing riders really feel this much push.'],
        [Infinity, 'beyond normal passenger comfort', 'Standing passengers would struggle at this rate.'],
    ];
    const DECEL_BANDS = [
        [0.5, 'gentle mainline / freight braking', 'Long heavy trains stop slowly and smoothly.'],
        [0.9, 'regional / high-speed service braking', 'Mainline passenger trains brake at roughly 0.6-0.9 m/s².'],
        [1.4, 'metro / light rail service braking', 'NYC subway cars brake at about 1.3 m/s² (3 mph/s).'],
        [Infinity, 'harsher than normal service braking', 'Standing riders will be thrown around.'],
    ];
    const SLOPE_BANDS = [
        [1.5, 'freight / mainline grade', 'Classic freight railways keep to about 1-1.5%.'],
        [3.5, 'mainline / high-speed grade', 'High-speed lines like Paris-Lyon reach about 3.5%.'],
        [6, 'metro / commuter grade', 'Most metros stay under roughly 4-5%.'],
        [9, 'steep light rail / hill tram', 'Hilly tram lines manage about 7-9%.'],
        [13, 'rubber-tyred metro or extreme tram', "Lausanne's M2 climbs up to about 12%."],
        [Infinity, 'rack-railway territory', 'Ordinary steel-wheel adhesion trains normally cannot climb this.'],
    ];
    const CARLEN_BANDS = [
        [12, 'small tram / people-mover car', 'Short single-section vehicles.'],
        [17, 'compact metro car', 'NYC A-division cars are 15.7 m (51 ft); London tube cars about 16 m.'],
        [21, 'standard heavy-metro car', 'NYC B-division cars are 18.3 m (60 ft); Japanese commuter cars about 20 m.'],
        [24, 'large metro car', 'Shanghai Type A cars are 22 m; older NYC 75-ft cars are 22.9 m.'],
        [28, 'commuter / intercity coach', 'UIC coaches are 26.4 m; US bilevel coaches about 26 m (85 ft).'],
        [Infinity, 'articulated tram / very long car', 'Multi-section trams run 30-45 m.'],
    ];
    const TRAINLEN_BANDS = [
        [40, 'a single tram', 'One or two short tram sections.'],
        [100, 'a short tram / light-rail consist', 'Typical of 2-4 car light rail.'],
        [200, 'a typical metro train', 'A 10-car NYC B-division train is about 183 m (600 ft).'],
        [300, 'a long metro / commuter train', "Tokyo's 11-car Yamanote trains are about 220 m."],
        [430, 'a high-speed train set', 'A 16-car Shinkansen is about 400 m.'],
        [Infinity, 'longer than almost any passenger platform', 'More freight-length than passenger-length.'],
    ];
    const PLATFORM_BANDS = [
        [60, 'tram stop', 'Room for a single tram or two.'],
        [120, 'light-rail / short metro platform', 'Many older tube and light-rail stations are in this range.'],
        [200, 'standard metro platform', 'NYC platforms are 480-600 ft (146-183 m).'],
        [300, 'long metro / commuter platform', 'Fits 11-12 car commuter trains.'],
        [430, 'high-speed platform', 'Shinkansen platforms are about 400 m.'],
        [Infinity, 'mega platform', 'Longer than nearly every real platform.'],
    ];
    const RADIUS_BANDS = [
        [35, 'tight tram curve', 'Street trams can turn at about 20-25 m.'],
        [100, 'light-rail curve', 'Light rail typically needs roughly 50-100 m.'],
        [250, 'metro curve', 'Metro minimum radii are usually around 100-200 m.'],
        [1000, 'commuter / mainline curve', 'Typical of 100-160 km/h railways.'],
        [3000, 'fast mainline curve', 'Roughly what 160-200 km/h running needs.'],
        [Infinity, 'high-speed rail curve', 'HSR lines use about 4,000-7,000 m curves.'],
    ];
    const pick = (table, x) => table.find((row) => x < row[0]);

    // Money formatting for hints ($1.5M, $320k ...).
    function money(n) {
        const a = Math.abs(n);
        if (a >= 1e9) return '$' + +(n / 1e9).toFixed(2) + 'B';
        if (a >= 1e6) return '$' + +(n / 1e6).toFixed(1) + 'M';
        if (a >= 1e3) return '$' + +(n / 1e3).toFixed(1) + 'k';
        return '$' + +n.toFixed(2);
    }
    // Cost bands are deliberately rough: real projects vary enormously by country and era.
    const CARCOST_BANDS = [
        [1.5e6, 'a small tram / people-mover car', 'Compact street-running vehicles sit in this price range.'],
        [3e6, 'a standard metro car', 'Recent subway orders run very roughly $2-4 million per car.'],
        [5e6, 'a modern light-rail / metro car', 'Newer, higher-spec fleets cost more per car.'],
        [8e6, 'a commuter / regional EMU car', 'Bilevel and regional multiple-unit cars land around here.'],
        [Infinity, 'a high-speed train car', 'High-speed sets cost very roughly $5-10 million per car.'],
    ];
    const TRACKCOST_BANDS = [
        [5e3, 'cheap surface track', 'Basic ballasted track on flat, open land.'],
        [25e3, 'surface light rail or a commuter line', 'US light-rail projects often cost $30-100 million per mile.'],
        [100e3, 'elevated or heavy surface construction', 'Elevated metro viaducts commonly run $100-300 million per mile.'],
        [400e3, 'a typical bored subway', 'Subway tunneling is often $300-700 million per mile.'],
        [Infinity, 'NYC-style mega-project tunneling', 'The Second Avenue Subway cost roughly $2.5 billion per mile.'],
    ];
    const STATIONCOST_BANDS = [
        [5e6, 'a simple halt / tram stop', 'Basic platforms with minimal structure.'],
        [30e6, 'a light-rail station', 'At-grade stations often cost a few to a few dozen million.'],
        [150e6, 'a standard metro station', 'New underground stations commonly cost $100-300 million.'],
        [500e6, 'a large underground station', 'Deep, cavernous stations reach several hundred million.'],
        [Infinity, 'a megastation', 'New York\'s Second Avenue stations cost roughly $0.7-1 billion each.'],
    ];
    const TRAINOP_BANDS = [
        [150, 'a tiny automated shuttle', 'Little or no crew cost.'],
        [450, 'light rail or a lean metro', 'One driver plus modest traction power.'],
        [900, 'a typical heavy-metro train', 'Crew, power and wear for a busy metro train.'],
        [1600, 'an expensive heavy-rail train', 'Long trains and larger crews push this up.'],
        [Infinity, 'high-speed / intercity scale', 'Big trainsets with large crews and heavy power draw.'],
    ];
    const CAROP_BANDS = [
        [20, 'a light tram section', 'Cleaning and light maintenance per car-hour.'],
        [60, 'a metro car', 'Cleaning, maintenance and wear per car-hour.'],
        [150, 'a heavy commuter car', 'Bigger cars wear faster and need more upkeep.'],
        [Infinity, 'a high-speed car', 'High-speed running means costly maintenance.'],
    ];
    const TRACKMAINT_BANDS = [
        [0.3, 'a lightly used surface line', 'Little traffic means little wear.'],
        [1, 'a typical urban rail line', 'Typical of a moderately busy line.'],
        [3, 'a busy metro line', 'Heavy traffic wears track fast.'],
        [8, 'a tunnel-heavy, high-wear network', 'Tunnels need ventilation, drainage and constant inspection.'],
        [Infinity, 'extreme upkeep', 'Far above ordinary maintenance budgets.'],
    ];
    const STATIONMAINT_BANDS = [
        [1500, 'an unstaffed halt', 'Minimal cleaning and power.'],
        [6000, 'a typical station', 'Staff, cleaning, lighting and escalators.'],
        [20000, 'a large staffed station', 'Many escalators, fare gates and staff.'],
        [Infinity, 'a major hub', 'Huge multi-level complexes cost the most to run.'],
    ];
    const PORTAL_BANDS = [
        [5e6, 'a small cut-and-cover portal', 'A short ramp into a shallow tunnel.'],
        [25e6, 'a standard tunnel portal', 'A typical portal with retaining walls and drainage.'],
        [Infinity, 'a major portal structure', 'Large portals for wide or deep tunnels.'],
    ];
    const CAPACITY_BANDS = [
        [70, 'a tram section / small vehicle', 'Short vehicles carry few riders each.'],
        [140, 'a light-rail / commuter car', 'Mixed seating and standing room.'],
        [220, 'a standard metro car', 'Typical of a busy metro car with standing riders.'],
        [320, 'a high-capacity metro car', 'Roughly crush-load figures for Tokyo-style commuter cars.'],
        [Infinity, 'a car beyond any real design', 'More riders than real cars hold, even crush-loaded.'],
    ];
    const STOPTIME_BANDS = [
        [20, 'rapid-turnover metro dwell', 'Tokyo-style operations dwell about 20 seconds.'],
        [35, 'a standard metro dwell', 'Most metros hold 25-35 seconds per stop.'],
        [60, 'a commuter / regional dwell', 'Longer stops for bigger crowds and more doors to clear.'],
        [Infinity, 'a long intercity dwell', 'Intercity services dwell a minute or more.'],
    ];
    const TPH_BANDS = [
        [8, 'an infrequent regional service', 'About one train every 7+ minutes.'],
        [20, 'a typical metro or light-rail line', 'A train every 3-6 minutes.'],
        [30, 'a busy metro line', 'Trains every 2-3 minutes.'],
        [42, 'a very high-frequency metro', 'London\'s Victoria line runs about 36 trains an hour; Moscow lines run 40+.'],
        [Infinity, 'beyond real-world practice', 'Even the busiest signalled lines top out near 40-50.'],
    ];
    const WIDTH_BANDS = [
        [2.4, 'a narrow tram / small tube train', 'Many street trams are 2.3-2.65 m wide.'],
        [2.75, 'a tube / light-rail train', 'London tube trains are about 2.6 m wide.'],
        [3.1, 'a standard metro / commuter train', 'NYC subway cars are 3.05 m (10 ft) wide; Japanese commuter cars 2.8-3.0 m.'],
        [3.5, 'a wide-body train', 'A Shinkansen is about 3.4 m wide.'],
        [Infinity, 'wider than any real passenger train', 'Standard loading gauges rarely allow more than about 3.5 m.'],
    ];
    const SPACING_BANDS = [
        [0.5, 'tight double track (tram / tube)', 'Very little space between neighbouring tracks.'],
        [1.5, 'standard metro double track', 'Enough room for trains to pass at speed in tunnels.'],
        [3, 'mainline spacing', 'Generous gaps for fast passing trains and maintenance.'],
        [Infinity, 'very wide spacing', 'Room for a platform or extra track between lines.'],
    ];
    const CLEARANCE_BANDS = [
        [1, 'tight tunnel / tram clearance', 'Little room beyond the track and platform edge.'],
        [2.5, 'typical structure clearance', 'Standard padding for walls, fences and structures.'],
        [Infinity, 'a generous right-of-way', 'Wide margins for noise barriers, drainage or future expansion.'],
    ];
    const CARSET_BANDS = [
        [2, 'cars sold one at a time', 'Fleets can be built up car by car.'],
        [3, 'married pairs', 'Cars come in two-car pairs, common on metro fleets.'],
        [5, 'small fixed sets', 'Three- or four-car units are common on light rail and regional lines.'],
        [Infinity, 'fixed multi-car trainsets', 'High-speed and some commuter sets are bought whole.'],
    ];

    // Stored-unit value of a draft field (NaN when blank or invalid).
    function rawVal(d, path, unit) {
        const s = d.vals[path];
        if (s === '' || s == null) return NaN;
        const n = Number(s);
        return isFinite(n) ? n / scaleOf(FIELD_BY_PATH[path], unit) : NaN;
    }
    const speedLine = (x) => `${x.toFixed(1)} m/s · ${(x * 3.6).toFixed(0)} km/h · ${(x * SPEED_UNITS.mph.scale).toFixed(0)} mph`;

    // Returns { title, lines } or null.
    function hintFor(path, d, unit) {
        const x = rawVal(d, path, unit);
        if (!isFinite(x)) return null;
        let b;
        switch (path) {
            case 'stats.maxSpeed':
                b = pick(SPEED_BANDS, x);
                return { title: 'Resembles a ' + b[1], lines: [b[2], speedLine(x)] };
            case 'stats.maxSpeedLocalStation':
                b = pick(SPEED_BANDS, x);
                return { title: 'Station track: ' + b[1] + ' pace', lines: [speedLine(x)] };
            case 'stats.maxAcceleration':
                b = pick(ACCEL_BANDS, x);
                return { title: 'Resembles a ' + b[1], lines: [b[2]] };
            case 'stats.maxDeceleration':
                b = pick(DECEL_BANDS, x);
                return { title: 'Resembles ' + b[1], lines: [b[2]] };
            case 'stats.maxSlopePercentage':
                b = pick(SLOPE_BANDS, x);
                return { title: 'Resembles a ' + b[1], lines: [b[2]] };
            case 'stats.minTurnRadius':
                b = pick(RADIUS_BANDS, x);
                return { title: 'Resembles a ' + b[1], lines: [b[2]] };
            case 'stats.carLength': {
                b = pick(CARLEN_BANDS, x);
                const lines = [b[2]];
                const mx = rawVal(d, 'stats.maxCars', unit);
                if (isFinite(mx)) lines.push(`Longest train: ${mx} × ${fmt(x)} m = ${fmt(mx * x)} m`);
                return { title: 'Resembles a ' + b[1], lines };
            }
            case 'stats.minCars':
            case 'stats.defaultCars':
            case 'stats.maxCars': {
                const len = rawVal(d, 'stats.carLength', unit);
                if (!isFinite(len)) return null;
                const total = x * len;
                b = pick(TRAINLEN_BANDS, total);
                return { title: `${plural(x, 'car')} × ${fmt(len)} m = ${fmt(total)} m`, lines: ['About the length of ' + b[1] + '.', b[2]] };
            }
            case 'stats.minStationLength':
            case 'stats.maxStationLength': {
                b = pick(PLATFORM_BANDS, x);
                const lines = [b[2]];
                const len = rawVal(d, 'stats.carLength', unit);
                if (isFinite(len) && len > 0) lines.push(`Fits ${plural(Math.floor(x / len + 1e-9), 'car')} of ${fmt(len)} m.`);
                return { title: 'Resembles a ' + b[1], lines };
            }
            case 'stats.minStationTurnRadius':
                b = pick(RADIUS_BANDS, x);
                return { title: 'Station curve like a ' + b[1], lines: [b[2]] };
            case 'stats.carCost': {
                b = pick(CARCOST_BANDS, x);
                const lines = [b[2]];
                const mx = rawVal(d, 'stats.maxCars', unit);
                if (isFinite(mx)) lines.push(`Longest train: ${mx} cars × ${money(x)} = ${money(mx * x)}`);
                return { title: 'Priced like ' + b[1], lines };
            }
            case 'stats.baseTrackCost':
                b = pick(TRACKCOST_BANDS, x);
                return { title: 'Priced like ' + b[1], lines: [b[2], `${money(x * 1000)} per km · ${money(x * 1609.344)} per mile`] };
            case 'stats.baseStationCost':
                b = pick(STATIONCOST_BANDS, x);
                return { title: 'Priced like ' + b[1], lines: [b[2]] };
            case 'stats.trainOperationalCostPerHour':
                b = pick(TRAINOP_BANDS, x);
                return { title: 'Upkeep like ' + b[1], lines: [b[2], `${money(x)} per train per hour`] };
            case 'stats.carOperationalCostPerHour':
                b = pick(CAROP_BANDS, x);
                return { title: 'Upkeep like ' + b[1], lines: [b[2], `${money(x)} per car per hour`] };
            case 'stats.trackMaintenanceCostPerMeter':
                b = pick(TRACKMAINT_BANDS, x);
                return { title: 'Upkeep like ' + b[1], lines: [b[2], `${money(x * 1000 * 365)} per km per year`] };
            case 'stats.stationMaintenanceCostPerYear':
                b = pick(STATIONMAINT_BANDS, x);
                return { title: 'Upkeep like ' + b[1], lines: [b[2], `If charged daily: ${money(x * 365)} per year`] };
            case 'portalCost':
            case 'rampCost':
                b = pick(PORTAL_BANDS, x);
                return { title: 'Priced like ' + b[1], lines: [b[2]] };
            case 'stats.capacityPerCar': {
                b = pick(CAPACITY_BANDS, x);
                const lines = [b[2]];
                const mx = rawVal(d, 'stats.maxCars', unit);
                if (isFinite(mx)) lines.push(`Full train: ${mx} × ${fmt(x)} = ${Math.round(mx * x).toLocaleString('en-US')} riders`);
                return { title: 'Resembles ' + b[1], lines };
            }
            case 'stats.stopTimeSeconds':
                b = pick(STOPTIME_BANDS, x);
                return { title: 'Resembles ' + b[1], lines: [b[2]] };
            case 'stats.tphLimit':
                b = pick(TPH_BANDS, x);
                return { title: 'Resembles ' + b[1], lines: [b[2], `${Math.round(3600 / x)} seconds between trains at the cap`] };
            case 'stats.trainWidth':
                b = pick(WIDTH_BANDS, x);
                return { title: 'Resembles ' + b[1], lines: [b[2]] };
            case 'stats.parallelTrackSpacing':
                b = pick(SPACING_BANDS, x);
                return { title: 'Resembles ' + b[1], lines: [b[2]] };
            case 'stats.trackClearance':
                b = pick(CLEARANCE_BANDS, x);
                return { title: 'Resembles ' + b[1], lines: [b[2]] };
            case 'stats.carsPerCarSet':
                b = pick(CARSET_BANDS, x);
                return { title: 'Resembles ' + b[1], lines: [b[2]] };
            default:
                return null;
        }
    }

    // -------------------------------------------------------- train-vs-platform fit check
    // v needs: minCars, maxCars, carLength, maxStationLength (stored units).
    // Assumes a platform has to be at least as long as the train that stops at it.
    function fitCheck(v) {
        if (!v) return null;
        const { minCars, maxCars, carLength, maxStationLength } = v;
        if (![minCars, maxCars, carLength, maxStationLength].every((n) => typeof n === 'number' && isFinite(n)) || carLength <= 0) return null;
        const minTrain = minCars * carLength;
        const maxTrain = maxCars * carLength;
        const fitCars = Math.floor(maxStationLength / carLength + 1e-9);
        const fixes = { stationLength: Math.ceil(maxTrain - 1e-9) };
        if (maxTrain <= maxStationLength + 1e-9) {
            return {
                level: 'ok', maxTrain, minTrain, fitCars, fixes, fields: [],
                message: `Longest train (${maxCars} cars × ${fmt(carLength)} m = ${fmt(maxTrain)} m) fits the longest platform (${fmt(maxStationLength)} m).`,
            };
        }
        if (minTrain > maxStationLength + 1e-9) {
            return {
                level: 'error', maxTrain, minTrain, fitCars, fixes,
                fields: ['stats.minCars', 'stats.maxCars', 'stats.carLength', 'stats.maxStationLength'],
                message: `Even the shortest train (${plural(minCars, 'car')} × ${fmt(carLength)} m = ${fmt(minTrain)} m) is longer than the longest platform (${fmt(maxStationLength)} m). No train of this type can stop at any station.`,
            };
        }
        if (fitCars >= minCars && fitCars >= 1) fixes.maxCars = fitCars;
        return {
            level: 'warn', maxTrain, minTrain, fitCars, fixes,
            fields: ['stats.maxCars', 'stats.carLength', 'stats.maxStationLength'],
            message: `A full-length train (${maxCars} cars × ${fmt(carLength)} m = ${fmt(maxTrain)} m) is longer than the longest platform (${fmt(maxStationLength)} m). Trains with more than ${plural(fitCars, 'car')} won't fit in stations.`,
        };
    }

    // ------------------------------------------------------------------ state
    // saved.custom[id]    = full definition of a type this mod created
    // saved.overrides[id] = patch applied on top of a built-in/other-mod type
    // saved.deleted[id]   = { custom: bool, def? }  types hidden via Delete (restorable)
    // saved.installed[id] = presetId                custom types that were installed from a library preset
    let saved = { custom: {}, overrides: {}, deleted: {}, installed: {} };
    let prefs = { speedUnit: 'kmh', open: {} };
    // The preset library is kept in this mod's own storage, never in a game save.
    let library = { presets: {}, groups: {}, costSets: {} };
    const listeners = new Set();
    const notify = () => { listeners.forEach((fn) => { try { fn(); } catch (e) { /* unmounted */ } }); };

    // Pristine copies of every type as first seen. Kept on window so reloadMods
    // (which keeps registered types) doesn't turn edited values into the baseline.
    if (!window.__trainWorkshopBaseline) {
        window.__trainWorkshopBaseline = clone(api.trains.getTrainTypes());
    }
    const baseline = window.__trainWorkshopBaseline;

    const persist = () => store.set('saved', saved);

    function applySaved() {
        for (const id of Object.keys(saved.custom)) {
            try { api.trains.registerTrainType(clone(saved.custom[id])); }
            catch (e) { console.error('[Train Workshop] register failed for', id, e); }
        }
        // Deleted custom types stay registered but hidden so saves that use them keep loading.
        for (const id of Object.keys(saved.deleted)) {
            const e = saved.deleted[id];
            if (!e || !e.custom || !isObj(e.def) || saved.custom[id]) continue;
            try { const d = clone(e.def); d.invisible = true; api.trains.registerTrainType(d); }
            catch (err) { console.error('[Train Workshop] register failed for deleted type', id, err); }
        }
        for (const id of Object.keys(saved.overrides)) {
            if (!api.trains.getTrainType(id)) continue;
            try { api.trains.modifyTrainType(id, clone(saved.overrides[id])); }
            catch (e) { console.error('[Train Workshop] modify failed for', id, e); }
        }
    }

    // Names of edited/custom types whose longest train doesn't fit their longest platform.
    function fitProblems() {
        const ids = Array.from(new Set(Object.keys(saved.custom).concat(Object.keys(saved.overrides))));
        const out = [];
        for (const id of ids) {
            if (saved.deleted[id]) continue;
            const t = api.trains.getTrainType(id);
            const fc = t && fitCheck(t.stats);
            if (fc && fc.level !== 'ok') out.push(t.name || id);
        }
        return out;
    }

    // ------------------------------------------------------------ core logic
    function makeDraft(t, unit) {
        const d = { vals: {}, flags: {}, compat: (t.compatibleTrackTypes || [t.id]).slice() };
        for (const f of ALL_FIELDS) {
            const cur = getPath(t, f.path);
            d.vals[f.path] = cur == null ? '' : String(round(cur * scaleOf(f, unit)));
        }
        for (const f of FLAGS) d.flags[f.path] = !!getPath(t, f.path);
        d.name = t.name || '';
        d.description = t.description || '';
        d.color = (t.appearance && t.appearance.color) || '#888888';
        d.roofStyle = (t.appearance && t.appearance.roofStyle) || '';
        return d;
    }

    // Turn a draft into a minimal patch vs. the current record. Returns {patch, changed} or {error}.
    function buildPatch(d, t, unit) {
        const patch = {};
        let changed = false;
        const set = (path, val) => { setPath(patch, path, val); changed = true; };

        for (const f of ALL_FIELDS) {
            const raw = String(d.vals[f.path] == null ? '' : d.vals[f.path]).trim();
            const cur = getPath(t, f.path);
            if (raw === '') {
                if (!f.optional && cur != null) return { error: `${f.label} can't be empty` };
                continue;
            }
            const scale = scaleOf(f, unit);
            const disp = Number(raw);
            if (!isFinite(disp)) return { error: `${f.label} must be a number` };
            const val = disp / scale;
            const lo = f.min != null ? f.min : 0;
            if (val < lo - 1e-9) return { error: `${f.label} must be at least ${round(lo * scale)} ${unitOf(f, unit)}`.trim() };
            if (cur != null && (disp === round(cur * scale) || Math.abs(val - cur) <= 1e-9 * Math.max(1, Math.abs(cur)))) continue;
            set(f.path, val);
        }

        const eff = (path) => {
            const v = getPath(patch, path);
            return v !== undefined ? v : getPath(t, path);
        };
        if (eff('stats.minCars') > eff('stats.maxCars')) return { error: 'Min cars cannot exceed max cars' };
        const dc = eff('stats.defaultCars');
        if (dc != null && (dc < eff('stats.minCars') || dc > eff('stats.maxCars'))) return { error: 'Default cars must be between min and max cars' };
        if (eff('stats.minStationLength') > eff('stats.maxStationLength')) return { error: 'Min platform length cannot exceed max platform length' };

        if (d.name.trim() && d.name !== t.name) set('name', d.name.trim());
        if (d.description !== (t.description || '')) set('description', d.description);
        if (/^#[0-9a-fA-F]{6}$/.test(d.color) && d.color !== (t.appearance && t.appearance.color)) set('appearance.color', d.color);
        const roof = d.roofStyle === 'rounded' || d.roofStyle === 'boxy' ? d.roofStyle : undefined;
        if (roof && roof !== (t.appearance && t.appearance.roofStyle)) set('appearance.roofStyle', roof);
        for (const f of FLAGS) {
            if (d.flags[f.path] !== !!getPath(t, f.path)) set(f.path, d.flags[f.path]);
        }
        const compat = Array.from(new Set([t.id].concat(d.compat)));
        const curCompat = t.compatibleTrackTypes || [t.id];
        if (compat.slice().sort().join() !== curCompat.slice().sort().join()) set('compatibleTrackTypes', compat);

        return { patch, changed };
    }

    async function applyPatch(id, patch) {
        if (!api.trains.getTrainType(id)) throw new Error(`Unknown train type "${id}"`);
        if (patch.invisible === true && !saved.custom[id] && isLastBase(id)) throw new Error('Keep at least one base train visible');
        api.trains.modifyTrainType(id, patch);
        if (saved.custom[id]) saved.custom[id] = clone(api.trains.getTrainType(id));
        else saved.overrides[id] = deepMerge(saved.overrides[id] || {}, patch);
        await persist();
        notify();
    }

    async function createType(id, name, baseId) {
        id = String(id || '').trim();
        if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id)) throw new Error('Id must be 2-41 chars: lowercase letters, digits, dashes');
        if (api.trains.getTrainType(id)) throw new Error(`Id "${id}" already exists`);
        const base = api.trains.getTrainType(baseId);
        if (!base) throw new Error(`Base type "${baseId}" not found`);
        const def = clone(base);
        def.id = id;
        def.name = String(name || '').trim() || id;
        def.description = `Custom type based on ${base.name}`;
        def.compatibleTrackTypes = [id];
        delete def.compatibleStationTrackTypes;
        delete def.trackConversions;
        def.invisible = false;
        api.trains.registerTrainType(def);
        saved.custom[id] = clone(api.trains.getTrainType(id));
        await persist();
        notify();
        return id;
    }

    async function resetType(id) {
        if (saved.deleted[id]) throw new Error('Restore this type first');
        if (saved.custom[id]) throw new Error('Custom types have no original to reset to; edit or hide them instead');
        const base = baseline[id];
        if (!base) throw new Error(`No baseline recorded for "${id}"`);
        const patch = {};
        for (const f of ALL_FIELDS) setPath(patch, f.path, getPath(base, f.path));
        for (const f of FLAGS) setPath(patch, f.path, getPath(base, f.path));
        setPath(patch, 'name', base.name);
        setPath(patch, 'description', base.description);
        setPath(patch, 'appearance.color', getPath(base, 'appearance.color'));
        setPath(patch, 'appearance.roofStyle', getPath(base, 'appearance.roofStyle'));
        patch.compatibleTrackTypes = clone(base.compatibleTrackTypes || [id]);
        api.trains.modifyTrainType(id, patch);
        delete saved.overrides[id];
        await persist();
        notify();
    }

    function exportJson() {
        return JSON.stringify({ format: 'train-workshop', version: 1, custom: saved.custom, overrides: saved.overrides }, null, 2);
    }

    async function importJson(text) {
        let data;
        try { data = JSON.parse(text); } catch (e) { throw new Error('Not valid JSON'); }
        if (!data || data.format !== 'train-workshop') throw new Error('Not a Train Workshop export');
        const custom = isObj(data.custom) ? sanitize(data.custom) : {};
        const overrides = isObj(data.overrides) ? sanitize(data.overrides) : {};
        for (const id of Object.keys(custom)) {
            const def = custom[id];
            if (BAD_KEYS[id] || !isObj(def) || def.id !== id || typeof def.name !== 'string' || !isObj(def.stats) || !isObj(def.appearance)) {
                throw new Error(`Custom type "${id}" is malformed`);
            }
        }
        for (const id of Object.keys(custom)) {
            api.trains.registerTrainType(clone(custom[id]));
            saved.custom[id] = clone(api.trains.getTrainType(id));
        }
        for (const id of Object.keys(overrides)) {
            if (BAD_KEYS[id] || !isObj(overrides[id]) || !api.trains.getTrainType(id)) continue;
            if (saved.custom[id]) continue;
            api.trains.modifyTrainType(id, clone(overrides[id]));
            saved.overrides[id] = deepMerge(saved.overrides[id] || {}, overrides[id]);
        }
        await persist();
        notify();
        return { custom: Object.keys(custom).length, overrides: Object.keys(overrides).length };
    }

    // ------------------------------------------------- delete / restore
    // The game has no unregister call, so "delete" means: hidden from every picker and removed from
    // this editor. The type stays registered (invisible) so saves that use it keep loading.
    const visibleIds = () => Object.keys(api.trains.getTrainTypes()).filter((id) => !saved.deleted[id]);

    // Best effort: how many trains in the current game use this type (null when it can't be told).
    function countTrainsUsing(id) {
        try {
            const gs = api.gameState;
            const fn = gs && (gs.getTrains || gs.getAllTrains);
            if (typeof fn !== 'function') return null;
            const list = fn.call(gs);
            const arr = Array.isArray(list) ? list : isObj(list) ? Object.keys(list).map((k) => list[k]) : null;
            return arr ? arr.filter((t) => t && t.trainType === id).length : null;
        } catch (e) { return null; }
    }

    // Base trains are everything this mod didn't create. At least one must stay usable.
    const usableBase = () => Object.keys(api.trains.getTrainTypes())
        .filter((id) => !saved.custom[id] && !saved.deleted[id] && !api.trains.getTrainType(id).invisible);
    const isLastBase = (id) => { const u = usableBase(); return u.length === 1 && u[0] === id; };

    // Undo every delete and every "hide" on base trains. Also brings back deleted custom types.
    async function restoreAll() {
        let n = 0;
        for (const id of Object.keys(saved.deleted)) {
            try { await restoreType(id); n++; } catch (e) { console.error('[Train Workshop] restore failed', id, e); }
        }
        const hidden = Object.keys(api.trains.getTrainTypes()).filter((id) => !saved.custom[id] && !saved.deleted[id] &&
            saved.overrides[id] && saved.overrides[id].invisible);
        for (const id of hidden) {
            api.trains.modifyTrainType(id, { invisible: false });
            delete saved.overrides[id].invisible;
            if (!Object.keys(saved.overrides[id]).length) delete saved.overrides[id];
            n++;
        }
        await persist();
        notify();
        return n;
    }

    async function deleteType(id) {
        const t = api.trains.getTrainType(id);
        if (!t) throw new Error(`Unknown train type "${id}"`);
        if (saved.deleted[id]) throw new Error(`"${t.name}" is already deleted`);
        if (visibleIds().length <= 1) throw new Error('Keep at least one train type');
        if (isLastBase(id)) throw new Error('Keep at least one base train, or the game has nothing to fall back on');
        if (saved.custom[id]) {
            saved.deleted[id] = { custom: true, def: clone(saved.custom[id]) };
            delete saved.custom[id];
        } else {
            saved.deleted[id] = { custom: false };
            saved.overrides[id] = deepMerge(saved.overrides[id] || {}, { invisible: true });
        }
        api.trains.modifyTrainType(id, { invisible: true });
        await persist();
        notify();
    }

    async function restoreType(id) {
        const e = saved.deleted[id];
        if (!e) throw new Error(`"${id}" is not in the deleted list`);
        if (e.custom) {
            if (!isObj(e.def)) throw new Error('The saved definition for this type is missing');
            const def = clone(e.def);
            def.invisible = false;
            api.trains.registerTrainType(def);
            saved.custom[id] = clone(api.trains.getTrainType(id));
        } else {
            const base = baseline[id];
            api.trains.modifyTrainType(id, { invisible: !!(base && base.invisible) });
            if (saved.overrides[id]) {
                delete saved.overrides[id].invisible;
                if (!Object.keys(saved.overrides[id]).length) delete saved.overrides[id];
            }
        }
        delete saved.deleted[id];
        await persist();
        notify();
    }

    // Drops a deleted custom type's definition for good. It will no longer be registered in future
    // sessions, so a save that still uses it may fall back to another type.
    async function forgetDeleted(id) {
        const e = saved.deleted[id];
        if (!e) throw new Error(`"${id}" is not in the deleted list`);
        if (!e.custom) throw new Error('Built-in types can only be restored, not forgotten');
        delete saved.deleted[id];
        delete saved.installed[id];
        await persist();
        notify();
    }

    // ------------------------------------------------------- preset library
    // Presets are snapshots of train types. They live in this mod's storage, so they are never part
    // of a game save and do nothing until you install or apply them.
    const MAX_PRESETS = 500;
    const MAX_GROUPS = 100;
    const persistLib = () => store.set('library', library);
    const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36);
    const typeIdFor = (name) => { const s = slug(name); return s.length >= 2 ? s : s ? 'train-' + s : 'custom-train'; };
    function uniqueKey(map, base) {
        let k = base, n = 2;
        while (map[k] || BAD_KEYS[k]) k = `${base}-${n++}`;
        return k;
    }
    const cleanName = (s) => String(s == null ? '' : s).trim().slice(0, 60);

    // Is this a usable preset definition? (also used to vet imported files)
    function validDef(def) {
        if (!isObj(def) || !isObj(def.stats) || !isObj(def.appearance)) return false;
        if (JSON.stringify(def).length > 20000) return false;
        for (const f of ALL_FIELDS) {
            const v = getPath(def, f.path);
            if (v !== undefined && !(typeof v === 'number' && isFinite(v))) return false;
        }
        const c = def.appearance.color;
        if (c !== undefined && !(typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))) return false;
        if (def.compatibleTrackTypes !== undefined && !(Array.isArray(def.compatibleTrackTypes) && def.compatibleTrackTypes.every((x) => typeof x === 'string'))) return false;
        return true;
    }

    // What the form currently shows for a type (unsaved edits included), as a full definition.
    function snapshotType(t, draft, unit) {
        const def = clone(t);
        if (draft) {
            const res = buildPatch(draft, t, unit);
            if (res.error) throw new Error(res.error);
            if (res.changed) deepMerge(def, res.patch);
        }
        return def;
    }

    async function savePreset(name, def, note) {
        name = cleanName(name);
        if (!name) throw new Error('Give the preset a name');
        if (Object.keys(library.presets).length >= MAX_PRESETS) throw new Error('The library is full');
        if (!validDef(def)) throw new Error('That type cannot be saved as a preset');
        const id = uniqueKey(library.presets, 'p-' + (slug(name) || 'train'));
        const typeId = typeIdFor(name);
        const src = def.id;
        const d = sanitize(clone(def));
        // The source type's own id is not a "shares track with" link; drop it so installs start independent.
        if (Array.isArray(d.compatibleTrackTypes)) d.compatibleTrackTypes = d.compatibleTrackTypes.filter((x) => x !== src);
        d.id = typeId;
        library.presets[id] = { id, name, note: String(note || '').slice(0, 200), typeId, def: d, saved: Date.now() };
        await persistLib();
        notify();
        return id;
    }

    async function renamePreset(pid, name) {
        const p = library.presets[pid];
        if (!p) throw new Error('Preset not found');
        name = cleanName(name);
        if (!name) throw new Error('Give the preset a name');
        p.name = name;
        await persistLib();
        notify();
    }

    async function deletePreset(pid) {
        if (!library.presets[pid]) throw new Error('Preset not found');
        delete library.presets[pid];
        for (const gid of Object.keys(library.groups)) {
            library.groups[gid].presetIds = library.groups[gid].presetIds.filter((x) => x !== pid);
        }
        await persistLib();
        notify();
    }

    async function createGroup(name) {
        name = cleanName(name);
        if (!name) throw new Error('Give the group a name');
        if (Object.keys(library.groups).length >= MAX_GROUPS) throw new Error('Too many groups');
        const id = uniqueKey(library.groups, 'g-' + (slug(name) || 'group'));
        library.groups[id] = { id, name, presetIds: [] };
        await persistLib();
        notify();
        return id;
    }

    async function renameGroup(gid, name) {
        const g = library.groups[gid];
        if (!g) throw new Error('Group not found');
        name = cleanName(name);
        if (!name) throw new Error('Give the group a name');
        g.name = name;
        await persistLib();
        notify();
    }

    async function deleteGroup(gid) {
        if (!library.groups[gid]) throw new Error('Group not found');
        delete library.groups[gid];
        await persistLib();
        notify();
    }

    async function addToGroup(gid, pid) {
        const g = library.groups[gid];
        if (!g) throw new Error('Group not found');
        if (!library.presets[pid]) throw new Error('Preset not found');
        if (g.presetIds.indexOf(pid) < 0) g.presetIds.push(pid);
        await persistLib();
        notify();
    }

    async function removeFromGroup(gid, pid) {
        const g = library.groups[gid];
        if (!g) throw new Error('Group not found');
        g.presetIds = g.presetIds.filter((x) => x !== pid);
        await persistLib();
        notify();
    }

    const installedTypeIds = (pid) => Object.keys(saved.installed).filter((tid) => saved.installed[tid] === pid && saved.custom[tid]);

    // Registers a preset as a brand-new train type. Returns { id, status: installed | already | restored }.
    async function installPreset(pid) {
        const p = library.presets[pid];
        if (!p) throw new Error('Preset not found');
        const wanted = p.typeId;
        // Installing twice must not make a second copy: look the preset up by id, not by the suggested type id.
        const mine = Object.keys(saved.installed).filter((tid) => saved.installed[tid] === pid);
        const live = mine.find((tid) => saved.custom[tid] && api.trains.getTrainType(tid));
        if (live) return { id: live, status: 'already' };
        const trashed = mine.find((tid) => saved.deleted[tid] && saved.deleted[tid].custom);
        if (trashed) { await restoreType(trashed); return { id: trashed, status: 'restored' }; }
        let id = wanted, n = 2;
        while (api.trains.getTrainType(id) || saved.deleted[id]) id = `${wanted.slice(0, 36)}-${n++}`;
        const def = clone(p.def);
        def.id = id;
        def.name = p.name;
        const keep = (def.compatibleTrackTypes || []).filter((x) => x !== p.typeId && x !== id && api.trains.getTrainType(x) && !saved.deleted[x]);
        def.compatibleTrackTypes = [id].concat(keep);
        delete def.compatibleStationTrackTypes;
        delete def.trackConversions;
        def.invisible = false;
        api.trains.registerTrainType(def);
        saved.custom[id] = clone(api.trains.getTrainType(id));
        saved.installed[id] = pid;
        await persist();
        notify();
        return { id, status: 'installed' };
    }

    // Stats, costs, colors and flags from a preset, as a patch (name, description and track links are left alone).
    function presetPatch(def) {
        const patch = {};
        for (const f of ALL_FIELDS.concat(FLAGS.filter((x) => x.path !== 'invisible'))) {
            const v = getPath(def, f.path);
            if (v !== undefined) setPath(patch, f.path, clone(v));
        }
        for (const p of ['appearance.color', 'appearance.roofStyle']) {
            const v = getPath(def, p);
            if (v !== undefined) setPath(patch, p, v);
        }
        return patch;
    }

    async function applyPresetToType(pid, targetId) {
        const p = library.presets[pid];
        if (!p) throw new Error('Preset not found');
        if (!api.trains.getTrainType(targetId) || saved.deleted[targetId]) throw new Error('Pick a target train type');
        await applyPatch(targetId, presetPatch(p.def));
    }

    async function installGroup(gid) {
        const g = library.groups[gid];
        if (!g) throw new Error('Group not found');
        const out = { installed: 0, already: 0, restored: 0, failed: 0, ids: [] };
        for (const pid of g.presetIds.slice()) {
            try {
                const r = await installPreset(pid);
                out[r.status]++;
                out.ids.push(r.id);
            } catch (e) { out.failed++; }
        }
        return out;
    }

    // Deletes (hides) every type that was installed from this group's presets.
    async function removeGroupTypes(gid) {
        const g = library.groups[gid];
        if (!g) throw new Error('Group not found');
        let n = 0;
        for (const pid of g.presetIds) {
            for (const tid of installedTypeIds(pid)) {
                try { await deleteType(tid); n++; } catch (e) { /* keep going */ }
            }
        }
        return n;
    }

    function exportLibrary(gid) {
        let presets = library.presets, groups = library.groups, costSets = library.costSets;
        if (gid) {
            const g = library.groups[gid];
            if (!g) throw new Error('Group not found');
            groups = { [gid]: g };
            costSets = {};
            presets = {};
            g.presetIds.forEach((pid) => { if (library.presets[pid]) presets[pid] = library.presets[pid]; });
        }
        return JSON.stringify({ format: 'train-workshop-library', version: 1, presets, groups, costSets }, null, 2);
    }

    // Merges an export into the library. Identical presets are not duplicated; groups with the same name are merged.
    async function importLibrary(text) {
        let data;
        try { data = JSON.parse(text); } catch (e) { throw new Error('Not valid JSON'); }
        if (!data || data.format !== 'train-workshop-library') throw new Error('Not a Train Workshop library export');
        const inP = isObj(data.presets) ? sanitize(data.presets) : {};
        const inG = isObj(data.groups) ? sanitize(data.groups) : {};
        for (const k of Object.keys(inP)) {
            const p = inP[k];
            if (!isObj(p) || typeof p.name !== 'string' || !cleanName(p.name) || !validDef(p.def)) throw new Error(`Preset "${k}" is malformed`);
        }
        const inC = isObj(data.costSets) ? sanitize(data.costSets) : {};
        for (const k of Object.keys(inC)) {
            const c = inC[k];
            if (!isObj(c) || typeof c.name !== 'string' || !cleanName(c.name) || !validCostValues(c.values)) throw new Error(`Cost set "${k}" is malformed`);
        }
        const keyOf = (name, def) => cleanName(name) + '\u0000' + JSON.stringify(def);
        const existing = {};
        Object.keys(library.presets).forEach((pid) => { existing[keyOf(library.presets[pid].name, library.presets[pid].def)] = pid; });
        const map = {};
        let addedP = 0, addedG = 0;
        for (const k of Object.keys(inP)) {
            const p = inP[k];
            const def = clone(p.def);
            const typeId = typeof p.typeId === 'string' && /^[a-z0-9][a-z0-9-]{1,40}$/.test(p.typeId) ? p.typeId : typeIdFor(p.name);
            def.id = typeId;
            const key = keyOf(p.name, def);
            if (existing[key]) { map[k] = existing[key]; continue; }
            if (Object.keys(library.presets).length >= MAX_PRESETS) throw new Error('The library is full');
            const pid = uniqueKey(library.presets, 'p-' + (slug(p.name) || 'train'));
            library.presets[pid] = { id: pid, name: cleanName(p.name), note: String(p.note || '').slice(0, 200), typeId, def, saved: Date.now() };
            existing[key] = pid;
            map[k] = pid;
            addedP++;
        }
        for (const k of Object.keys(inG)) {
            const g = inG[k];
            if (!isObj(g) || typeof g.name !== 'string' || !cleanName(g.name) || !Array.isArray(g.presetIds)) throw new Error(`Group "${k}" is malformed`);
            const members = g.presetIds.map((x) => map[x]).filter(Boolean);
            let gid = Object.keys(library.groups).find((x) => library.groups[x].name === cleanName(g.name));
            if (!gid) {
                if (Object.keys(library.groups).length >= MAX_GROUPS) throw new Error('Too many groups');
                gid = uniqueKey(library.groups, 'g-' + (slug(g.name) || 'group'));
                library.groups[gid] = { id: gid, name: cleanName(g.name), presetIds: [] };
                addedG++;
            }
            members.forEach((pid) => { if (library.groups[gid].presetIds.indexOf(pid) < 0) library.groups[gid].presetIds.push(pid); });
        }
        const costKey = (name, values) => cleanName(name) + '\u0000' + JSON.stringify(COST_PATHS.map((p) => values[p]));
        const haveC = new Set(Object.keys(library.costSets).map((id) => costKey(library.costSets[id].name, library.costSets[id].values)));
        let addedC = 0;
        for (const k of Object.keys(inC)) {
            const c = inC[k];
            const key = costKey(c.name, c.values);
            if (haveC.has(key)) continue;
            if (Object.keys(library.costSets).length >= MAX_COSTSETS) throw new Error('Too many cost sets');
            const id = uniqueKey(library.costSets, 'c-' + (slug(c.name) || 'costs'));
            library.costSets[id] = { id, name: cleanName(c.name), values: clone(c.values), saved: Date.now() };
            haveC.add(key);
            addedC++;
        }
        await persistLib();
        notify();
        return { presets: addedP, groups: addedG, costSets: addedC };
    }

    // ---------------------------------------------------- loading stored data
    function normSaved(s) {
        const out = { custom: {}, overrides: {}, deleted: {}, installed: {} };
        if (!isObj(s)) return out;
        if (isObj(s.custom)) out.custom = sanitize(s.custom);
        if (isObj(s.overrides)) out.overrides = sanitize(s.overrides);
        if (isObj(s.installed)) out.installed = sanitize(s.installed);
        if (isObj(s.deleted)) {
            const d = sanitize(s.deleted);
            for (const id of Object.keys(d)) {
                if (!isObj(d[id])) continue;
                out.deleted[id] = { custom: !!d[id].custom };
                if (d[id].custom && isObj(d[id].def)) out.deleted[id].def = d[id].def;
            }
        }
        return out;
    }

    function normLibrary(l) {
        const out = { presets: {}, groups: {}, costSets: {} };
        if (!isObj(l)) return out;
        const lc = isObj(l.costSets) ? sanitize(l.costSets) : {};
        for (const id of Object.keys(lc)) {
            const c = lc[id];
            if (isObj(c) && typeof c.name === 'string' && validCostValues(c.values)) {
                out.costSets[id] = { id, name: cleanName(c.name) || id, values: c.values, saved: Number(c.saved) || 0 };
            }
        }
        const lp = isObj(l.presets) ? sanitize(l.presets) : {};
        for (const id of Object.keys(lp)) {
            const p = lp[id];
            if (isObj(p) && typeof p.name === 'string' && validDef(p.def)) {
                out.presets[id] = { id, name: cleanName(p.name) || id, note: String(p.note || '').slice(0, 200), typeId: typeof p.typeId === 'string' ? p.typeId : typeIdFor(p.name), def: p.def, saved: Number(p.saved) || 0 };
            }
        }
        const lg = isObj(l.groups) ? sanitize(l.groups) : {};
        for (const id of Object.keys(lg)) {
            const g = lg[id];
            if (isObj(g) && typeof g.name === 'string' && Array.isArray(g.presetIds)) {
                out.groups[id] = { id, name: cleanName(g.name) || id, presetIds: g.presetIds.filter((x) => out.presets[x]) };
            }
        }
        return out;
    }

    // ------------------------------------------------------------ cost sets
    // One click fills the whole Costs section of the form. The built-in sets are starter estimates
    // (the game documents no default values); "Copy costs from a type" uses the game's own numbers.
    const COST_PATHS = SECTIONS.filter((s) => s.title === 'Costs')[0].fields.map((f) => f.path);
    const mkCosts = (car, track, station, trainOp, carOp, trackMaint, stationMaint, portal, ramp) => ({
        'stats.carCost': car, 'stats.baseTrackCost': track, 'stats.baseStationCost': station,
        'stats.trainOperationalCostPerHour': trainOp, 'stats.carOperationalCostPerHour': carOp,
        'stats.trackMaintenanceCostPerMeter': trackMaint, 'stats.stationMaintenanceCostPerYear': stationMaint,
        portalCost: portal, rampCost: ramp,
    });
    const COST_SETS = [
        { id: 'tram', name: 'Tram', blurb: 'Street-level streetcar. Car, track, station and hourly costs follow the mod template\'s Streetcar example.', values: mkCosts(500000, 15000, 5000000, 100, 20, 0.6, 250, 3000000, 1000000) },
        { id: 'light-rail', name: 'Light rail', blurb: 'Modern light rail: cheap surface running, modest stations.', values: mkCosts(2000000, 40000, 20000000, 250, 35, 1.6, 1000, 10000000, 3000000) },
        { id: 'light-metro', name: 'Light metro', blurb: 'Compact automated or small-bore metro.', values: mkCosts(2500000, 60000, 50000000, 350, 45, 3, 2700, 20000000, 5000000) },
        { id: 'heavy-metro', name: 'Heavy metro', blurb: 'Full-size metro with big stations and tunnels.', values: mkCosts(3200000, 100000, 100000000, 550, 60, 4.5, 5500, 30000000, 8000000) },
        { id: 'commuter', name: 'Commuter rail', blurb: 'Surface-heavy suburban rail: pricey cars, cheaper track.', values: mkCosts(4500000, 50000, 40000000, 600, 80, 2, 2200, 15000000, 6000000) },
        { id: 'intercity', name: 'Intercity express', blurb: 'Fast regional trains on upgraded mainline track.', values: mkCosts(6000000, 70000, 80000000, 900, 110, 3, 4400, 25000000, 8000000) },
        { id: 'high-speed', name: 'High-speed rail', blurb: 'Dedicated high-speed line: expensive trainsets, straight and grade-separated track.', values: mkCosts(9000000, 150000, 200000000, 1400, 180, 6, 11000, 60000000, 20000000) },
        { id: 'maglev', name: 'Maglev', blurb: 'Experimental guideway tech: the priciest of everything.', values: mkCosts(12000000, 200000, 250000000, 1800, 230, 9, 13000, 90000000, 30000000) },
    ];

    // The cost fields of a type that actually hold numbers.
    function costsOfType(t) {
        const out = {};
        for (const p of COST_PATHS) {
            const v = getPath(t, p);
            if (typeof v === 'number' && isFinite(v)) out[p] = v;
        }
        return out;
    }
    // New draft with these cost values typed in (anything not listed is left alone).
    function draftWithCosts(d, values) {
        const vals = Object.assign({}, d.vals);
        for (const p of COST_PATHS) if (typeof values[p] === 'number' && isFinite(values[p])) vals[p] = String(round(values[p]));
        return Object.assign({}, d, { vals });
    }
    // New draft with every filled-in cost multiplied by k.
    function draftWithScaledCosts(d, k) {
        const vals = Object.assign({}, d.vals);
        for (const p of COST_PATHS) {
            const s = vals[p];
            const n = Number(s);
            if (s !== '' && s != null && isFinite(n)) vals[p] = String(round(n * k));
        }
        return Object.assign({}, d, { vals });
    }
    // Costs currently typed into the form (blank or invalid fields are skipped).
    function draftCostValues(d) {
        const out = {};
        for (const p of COST_PATHS) {
            const s = d.vals[p];
            const n = Number(s);
            if (s !== '' && s != null && isFinite(n) && n >= 0) out[p] = n;
        }
        return out;
    }
    function validCostValues(v) {
        if (!isObj(v)) return false;
        const keys = Object.keys(v);
        return keys.length > 0 && keys.every((k) => COST_PATHS.indexOf(k) >= 0 && typeof v[k] === 'number' && isFinite(v[k]) && v[k] >= 0);
    }

    // Your own cost sets live in the library (outside game saves) so they are backed up with it.
    const MAX_COSTSETS = 50;
    async function saveCostSet(name, values) {
        name = cleanName(name);
        if (!name) throw new Error('Give the cost set a name');
        if (!validCostValues(values)) throw new Error('Fill in at least one cost first');
        if (Object.keys(library.costSets).length >= MAX_COSTSETS) throw new Error('Too many cost sets');
        const id = uniqueKey(library.costSets, 'c-' + (slug(name) || 'costs'));
        library.costSets[id] = { id, name, values: clone(values), saved: Date.now() };
        await persistLib();
        notify();
        return id;
    }
    async function deleteCostSet(id) {
        if (!library.costSets[id]) throw new Error('Cost set not found');
        delete library.costSets[id];
        await persistLib();
        notify();
    }

    // ------------------------------------------------------- transit corner
    // k: tip | engineering | history | fact | quote. Only quotes I am confident are genuine are included.
    const KIND_LABEL = { tip: 'Tip', engineering: 'Engineering', history: 'History', fact: 'Fact', quote: 'Quote' };
    const TRIVIA = [
        // --- tips for building good lines
        { k: 'tip', t: 'Make your longest platform at least as long as your longest train, and leave room if you plan to add cars later.' },
        { k: 'tip', t: 'Halving the gap between trains doubles trains per hour, which doubles capacity without lengthening a single platform.' },
        { k: 'tip', t: 'High acceleration pays off when stations are close together. With long gaps between stops, top speed matters more.' },
        { k: 'tip', t: 'On a short line station cost dominates; on a long one, cost per meter of track takes over.' },
        { k: 'tip', t: 'Short dwell times need wide doors and level platforms. Boarding can limit a busy line long before top speed does.' },
        { k: 'tip', t: 'Stop spacing is a trade-off: more stations mean shorter walks but a slower ride for everyone passing through.' },
        { k: 'tip', t: 'Design transfer stations with care. A short, clear walk between lines makes the whole network feel faster.' },
        { k: 'tip', t: 'Running a line through the center, instead of ending it there, frees up platforms and saves riders a transfer.' },
        { k: 'tip', t: 'Flying junctions cost more than flat ones, but trains on crossing routes never have to wait for each other.' },
        { k: 'tip', t: 'Sharp curves force trains to slow down, so a gentler alignment can be worth the extra construction cost.' },
        // --- engineering
        { k: 'engineering', t: 'Braking distance grows with the square of speed: double the speed and a train needs four times the distance to stop.' },
        { k: 'engineering', t: 'Braking at 1.1 m/s², a train doing 22 m/s (79 km/h) needs about 220 m to stop.' },
        { k: 'engineering', t: 'A handy curve rule: radius (m) is roughly 11.8 × speed² (km/h) ÷ (cant + cant deficiency, in mm).' },
        { k: 'engineering', t: 'Cant, or superelevation, banks the track on curves so riders feel less sideways force.' },
        { k: 'engineering', t: 'Standard gauge, 1,435 mm (4 ft 8½ in), is used by more than half of the world\'s railway lines.' },
        { k: 'engineering', t: 'Steel wheels on steel rails roll with very little friction, which is why trains use far less energy per tonne moved than road vehicles.' },
        { k: 'engineering', t: 'Regenerative braking turns a braking train into a generator and feeds power back to the line for other trains to use.' },
        { k: 'engineering', t: 'Metros commonly run on 600 to 1,500 V DC; high-speed lines commonly use 25 kV AC from overhead wires.' },
        { k: 'engineering', t: 'Metro lines usually stay under about 4% grade, while Switzerland\'s Pilatus rack railway climbs at up to 48%.' },
        { k: 'engineering', t: 'Platform screen doors keep people off the tracks and make tunnels easier to cool and ventilate.' },
        { k: 'engineering', t: 'CBTC signalling tracks every train\'s position continuously, letting trains safely run less than two minutes apart.' },
        { k: 'engineering', t: 'Tunnel boring machines build most modern metro tunnels: a rotating cutter head digs while a shield protects the crew and concrete segments line the bore.' },
        { k: 'engineering', t: 'Loading gauge is the maximum train size a line allows, set by its tightest tunnel, bridge or platform.' },
        { k: 'engineering', t: 'A ten-car train of 60-ft (18.3 m) New York subway cars is about 183 m long, roughly a 600-ft platform.' },
        { k: 'engineering', t: 'Rubber-tyred metros such as Paris Line 11 (converted in 1956) and the Montréal Metro (1966) grip better, so they climb steeper grades and brake harder than steel-wheeled trains.' },
        { k: 'engineering', t: 'Articulated trams bend at their joints, so a 30 to 45 m vehicle can still take tight street corners.' },
        // --- history
        { k: 'history', t: 'London\'s Metropolitan Railway opened on 10 January 1863, the world\'s first underground passenger railway. Its trains were steam-powered.' },
        { k: 'history', t: 'Marc Brunel\'s tunnelling shield built the Thames Tunnel, which opened in 1843 as the first tunnel under a navigable river.' },
        { k: 'history', t: 'London\'s City & South London Railway opened in 1890 as the first deep-level electric tube line.' },
        { k: 'history', t: 'Siemens opened the first commercial electric tramway at Lichterfelde, near Berlin, in 1881.' },
        { k: 'history', t: 'Frank Sprague\'s Richmond, Virginia streetcar system (1888) showed that electric trams could serve a whole city.' },
        { k: 'history', t: 'Sprague\'s multiple-unit control (1897) let every car of a train be powered and driven from a single cab, the basis of modern electric multiple units.' },
        { k: 'history', t: 'Andrew Hallidie\'s San Francisco cable car made its first run in 1873, and cable cars still climb the city\'s hills.' },
        { k: 'history', t: 'Glasgow\'s subway opened in 1896 and was hauled by a cable until it was electrified in 1935.' },
        { k: 'history', t: 'Budapest\'s Millennium Underground opened in 1896, the first electric underground railway on the European continent.' },
        { k: 'history', t: 'Boston\'s Tremont Street Subway opened in 1897, the first subway in North America.' },
        { k: 'history', t: 'The Paris Métro opened in 1900, and Hector Guimard\'s Art Nouveau entrances became its signature.' },
        { k: 'history', t: 'New York\'s subway opened on 27 October 1904.' },
        { k: 'history', t: 'Chicago\'s first elevated line opened in 1892, and the downtown Loop followed in 1897.' },
        { k: 'history', t: 'Moscow\'s Metro opened in 1935 with marble, chandeliers and mosaics; its stations were meant to be "palaces for the people".' },
        { k: 'history', t: 'Harry Beck drew his schematic London Tube diagram in 1931. It ignored geography, and nearly every transit map since follows its lead.' },
        { k: 'history', t: 'London\'s Victoria line (1968) was the first tube line built for automatic train operation.' },
        { k: 'history', t: 'Lille\'s VAL, opened in 1983, is often cited as the first fully automatic, driverless metro.' },
        { k: 'history', t: 'Japan\'s Tokaido Shinkansen opened on 1 October 1964, days before the Tokyo Olympics, running from Tokyo to Osaka at up to 210 km/h.' },
        { k: 'history', t: 'The Channel Tunnel, opened in 1994, is about 50 km long, with roughly 38 km of it under the sea.' },
        { k: 'history', t: 'The Shanghai Maglev, opened in 2004, ran at up to 431 km/h in regular service until 2021, when it was slowed to 300 km/h.' },
        { k: 'history', t: 'In 2007 a modified French TGV reached 574.8 km/h, the speed record for a conventional wheeled train.' },
        { k: 'history', t: 'Hong Kong\'s MTR pairs rail with property development around its stations, using land value to help pay for the network.' },
        { k: 'history', t: 'Japanese private railways such as Hankyu pioneered building department stores and housing along their own lines to create riders.' },
        // --- facts
        { k: 'fact', t: 'Tokyo\'s Shinjuku Station has been recorded at about 3.5 million users a day, a world record for a railway station.' },
        { k: 'fact', t: 'Kyiv\'s Arsenalna, about 105 m down, was long the world\'s deepest metro station. Chongqing\'s Hongyancun (2022) now goes deeper, at 116 m.' },
        { k: 'fact', t: 'Switzerland\'s Gotthard Base Tunnel (2016) is about 57 km long, the longest railway tunnel in the world.' },
        { k: 'fact', t: 'Japan\'s Seikan Tunnel (1988) is about 54 km long and runs beneath the Tsugaru Strait.' },
        // --- quotes
        { k: 'quote', t: 'Frequency is freedom.', by: 'Jarrett Walker, transit planner' },
        { k: 'quote', t: 'Even the rich use public transport.', by: 'Enrique Peñalosa, on the mark of an advanced city (TED, 2013)' },
        { k: 'quote', t: 'If you can design one thing, you can design everything.', by: 'Massimo Vignelli, designer of the 1972 NYC subway map' },
        { k: 'quote', t: 'Make no little plans; they have no magic to stir men\'s blood.', by: 'Daniel Burnham (attributed)' },
    ];

    // ------------------------------------------------------------------- UI
    // Colors are translucent greys plus one accent, so the panel reads well in light and dark themes.
    const CSS = `
.tw{--tw-a:#38bdf8;--tw-ink:#04202e;--tw-line:rgba(127,127,127,.28);--tw-fill:rgba(127,127,127,.09);--tw-fill2:rgba(127,127,127,.2);display:flex;flex-direction:column;height:100%;min-height:0;font-size:12px;line-height:1.45;text-align:left}
.tw *{box-sizing:border-box}
:where(.tw) :where(button,input,select,textarea){font:inherit;color:inherit;margin:0}
.tw button{cursor:pointer}
.tw button:focus-visible,.tw input:focus-visible,.tw select:focus-visible,.tw textarea:focus-visible{outline:2px solid var(--tw-a);outline-offset:1px}
.tw-tabs{flex:0 0 auto;display:flex;gap:2px;padding:2px 10px 0;border-bottom:1px solid var(--tw-line)}
.tw-tab{background:none;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;padding:7px 10px;font-weight:600;opacity:.55}
.tw-tab:hover{opacity:.85}
.tw-tab[aria-selected="true"]{opacity:1;border-bottom-color:var(--tw-a)}
.tw-pane{flex:1 1 auto;min-height:0;flex-direction:column}
.tw-inner{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
.tw-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:10px 12px 14px;display:flex;flex-direction:column;gap:8px}
.tw-scroll>*{flex:0 0 auto}
.tw-card{border:1px solid var(--tw-line);background:var(--tw-fill);border-radius:10px;padding:9px 10px;display:flex;flex-direction:column;gap:6px}
.tw-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.tw-between{justify-content:space-between}
.tw-grow{flex:1 1 140px;min-width:0}
.tw-swatch{width:12px;height:30px;border-radius:4px;flex:0 0 auto}
.tw-select,.tw-text{background:var(--tw-fill);border:1px solid var(--tw-line);border-radius:7px;padding:5px 8px;min-width:0}
.tw-select option{color:#e5e7eb;background:#1f2937}
.tw-text{width:100%}
.tw-typesel{font-size:14px;font-weight:700}
.tw-seg{display:inline-flex;flex:0 0 auto;border:1px solid var(--tw-line);border-radius:7px;overflow:hidden}
.tw-seg button{background:none;border:0;padding:5px 8px;opacity:.65}
.tw-seg button[aria-pressed="true"]{background:var(--tw-a);color:var(--tw-ink);opacity:1;font-weight:700}
.tw-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(80px,1fr));gap:6px}
.tw-tile{border:1px solid var(--tw-line);border-radius:9px;padding:6px 8px;min-width:0}
.tw-tile b{display:block;font-size:13.5px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-tile span{display:block;font-size:9.5px;opacity:.6;text-transform:uppercase;letter-spacing:.05em}
.tw-ok{color:#16a34a;font-size:11px}
.tw-alert{flex:0 0 auto;padding:6px 12px 8px;border-top:1px solid var(--tw-line)}
.tw-banner{border:1px solid;border-radius:9px;padding:7px 10px;display:flex;flex-direction:column;gap:5px}
.tw-banner[data-fit="warn"]{border-color:#f59e0b;background:rgba(245,158,11,.16)}
.tw-banner[data-fit="error"]{border-color:#ef4444;background:rgba(239,68,68,.17)}
.tw-sec{border:1px solid var(--tw-line);border-radius:10px}
.tw-sec-h{width:100%;display:flex;align-items:center;gap:8px;background:var(--tw-fill);border:0;border-radius:9px;padding:8px 10px;text-align:left}
.tw-sec-h:hover{background:var(--tw-fill2)}
.tw-sec-h[aria-expanded="true"]{border-radius:9px 9px 0 0}
.tw-sec-h b{white-space:nowrap}
.tw-caret{display:inline-block;width:10px;opacity:.6;transition:transform .15s}
.tw-sec-h[aria-expanded="true"] .tw-caret{transform:rotate(90deg)}
.tw-sec-hint{margin-left:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.5;font-size:11px}
.tw-badge{margin-left:auto;background:var(--tw-a);color:var(--tw-ink);border-radius:99px;padding:0 7px;font-size:10px;font-weight:700;white-space:nowrap}
.tw-sec-hint+.tw-badge{margin-left:0}
.tw-sec-b{padding:10px;display:flex;flex-direction:column;gap:8px}
.tw-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.tw-field{position:relative;display:flex;flex-direction:column;gap:3px;min-width:0}
.tw-lab{display:flex;justify-content:space-between;align-items:baseline;gap:4px;font-size:11px;opacity:.85}
.tw-lab em{font-style:normal;color:#0c93d6;font-weight:700;white-space:nowrap}
.tw-input{display:flex;align-items:center;gap:5px;background:var(--tw-fill);border:1px solid var(--tw-line);border-radius:7px;padding:0 8px}
.tw-input:focus-within{border-color:var(--tw-a)}
.tw-input input{flex:1 1 0;width:100%;min-width:0;background:transparent;border:0;outline:0!important;padding:5px 0;box-shadow:none}
.tw-input input::-webkit-outer-spin-button,.tw-input input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.tw-input .u{opacity:.55;font-size:11px;white-space:nowrap}
.tw-input .u:empty{display:none}
.tw-input .u.pre{order:-1}
.tw-field[data-dirty] .tw-input{border-color:var(--tw-a);background:rgba(56,189,248,.13)}
.tw-field[data-flag="warn"] .tw-input{border-color:#f59e0b;background:rgba(245,158,11,.15)}
.tw-field[data-flag="error"] .tw-input{border-color:#ef4444;background:rgba(239,68,68,.16)}
.tw-tip{position:absolute;left:0;right:0;top:100%;margin-top:3px;z-index:60;pointer-events:none;background:#0f172a;color:#f1f5f9;border:1px solid rgba(148,163,184,.45);border-radius:8px;padding:6px 8px;font-size:11px;box-shadow:0 8px 22px rgba(0,0,0,.4)}
.tw-tip b{display:block}
.tw-tip div{opacity:.82}
.tw-btn{background:var(--tw-fill);border:1px solid var(--tw-line);border-radius:7px;padding:5px 11px;font-weight:600;white-space:nowrap}
.tw-btn:hover{background:var(--tw-fill2)}
.tw-btn.primary{background:var(--tw-a);border-color:var(--tw-a);color:var(--tw-ink)}
.tw-btn.primary:hover{filter:brightness(1.1)}
.tw-btn.danger{color:#ef4444;border-color:rgba(239,68,68,.55);background:transparent}
.tw-btn.danger:hover{background:rgba(239,68,68,.14)}
.tw-btn.sm{padding:2px 8px;font-size:11px;font-weight:500}
.tw-chip{background:var(--tw-fill);border:1px solid var(--tw-line);border-radius:99px;padding:3px 10px}
.tw-chip:hover{border-color:var(--tw-a)}
.tw-chip[aria-pressed="true"]{background:rgba(56,189,248,.22);border-color:var(--tw-a);font-weight:700}
.tw-presets{display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr));gap:6px}
.tw-preset{display:flex;flex-direction:column;align-items:flex-start;gap:1px;text-align:left;background:var(--tw-fill);border:1px solid var(--tw-line);border-radius:9px;padding:6px 9px}
.tw-preset:hover{border-color:var(--tw-a);background:var(--tw-fill2)}
.tw-preset small{font-size:10px;opacity:.65}
.tw-preset[aria-pressed="true"]{border-color:var(--tw-a);background:rgba(56,189,248,.22)}
.tw-userset{display:inline-flex}
.tw-userset .tw-chip{border-radius:99px 0 0 99px}
.tw-userset .tw-x{background:none;border:1px solid var(--tw-line);border-left:0;border-radius:0 99px 99px 0;padding:3px 9px;opacity:.65}
.tw-cap{font-size:10px;text-transform:uppercase;letter-spacing:.06em;font-weight:700;opacity:.6;margin-top:4px}
.tw-note{font-size:11px;opacity:.65}
.tw-rule{height:1px;background:var(--tw-line);margin:2px 0}
.tw-bar{flex:0 0 auto;display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 12px;border-top:1px solid var(--tw-line);background:var(--tw-fill)}
.tw-status{flex:1 1 110px;font-size:11px;opacity:.65}
.tw-status[data-status="dirty"]{color:#0c93d6;opacity:1;font-weight:700}
.tw-credit{flex:0 0 auto;text-align:center;font-size:9.5px;letter-spacing:.04em;opacity:.45;padding:2px 8px 4px}
.tw-check{display:flex;align-items:flex-start;gap:8px;cursor:pointer}
.tw-check input{accent-color:var(--tw-a);margin-top:2px}
.tw-color{width:100%;height:30px;padding:2px;background:var(--tw-fill);border:1px solid var(--tw-line);border-radius:7px}
.tw-area{width:100%;resize:vertical;background:var(--tw-fill);border:1px solid var(--tw-line);border-radius:7px;padding:6px 8px;font-size:11px}
.tw-danger{border:1px solid #ef4444;background:rgba(239,68,68,.12);border-radius:10px;padding:9px 10px;display:flex;flex-direction:column;gap:6px}
.tw-pills{display:flex;flex-wrap:wrap;gap:4px}
.tw-pill{font-size:10px;border-radius:99px;padding:1px 8px;background:var(--tw-fill2)}
.tw-pill.ok{background:rgba(34,197,94,.24)}
.tw-pill.warn{background:rgba(245,158,11,.28)}
.tw-empty{border:1px dashed var(--tw-line);border-radius:9px;padding:12px;text-align:center;opacity:.65}
.tw-feature{border:1px solid var(--tw-line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px;background:linear-gradient(135deg,rgba(56,189,248,.17),rgba(167,139,250,.13))}
.tw-saying{font-size:15px;line-height:1.5;font-weight:600;min-height:68px}
.tw-kind{align-self:flex-start;flex:0 0 auto;text-align:center;font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;border-radius:99px;padding:1px 7px;color:#04202e;background:#38bdf8}
.tw-kind[data-k="engineering"]{background:#fbbf24}
.tw-kind[data-k="history"]{background:#c4b5fd}
.tw-kind[data-k="fact"]{background:#86efac}
.tw-kind[data-k="quote"]{background:#f9a8d4}
.tw-entry{display:flex;align-items:flex-start;gap:8px;text-align:left;background:none;border:1px solid transparent;border-radius:8px;padding:6px 8px}
.tw-entry .tw-kind{width:84px}
.tw-entry:hover{background:var(--tw-fill)}
.tw-entry[aria-current="true"]{border-color:var(--tw-a);background:var(--tw-fill)}
`;

    function Btn(props) {
        const { variant, sm, children, ...rest } = props;
        const tone = variant === 'outline' ? '' : variant === 'danger' ? ' danger' : ' primary';
        return h('button', { type: 'button', className: 'tw-btn' + tone + (sm ? ' sm' : ''), ...rest }, children);
    }

    function Chip(props) {
        const { pressed, children, ...rest } = props;
        return h('button', { type: 'button', className: 'tw-chip', 'aria-pressed': pressed === undefined ? undefined : !!pressed, ...rest }, children);
    }

    const cap = (text, key) => h('div', { key, className: 'tw-cap' }, text);
    const note = (text, key) => h('div', { key, className: 'tw-note' }, text);

    // Collapsible block. The body is hidden, never unmounted, so typed values survive closing it.
    function Section(props) {
        return h('section', { className: 'tw-sec', 'data-section': props.id },
            h('button', { type: 'button', className: 'tw-sec-h', 'aria-expanded': props.open, onClick: props.onToggle },
                h('span', { className: 'tw-caret', 'aria-hidden': true }, '▸'),
                h('b', null, props.title),
                props.hint ? h('span', { className: 'tw-sec-hint' }, props.hint) : null,
                props.badge ? h('span', { className: 'tw-badge' }, props.badge) : null),
            h('div', { className: 'tw-sec-b', style: { display: props.open ? undefined : 'none' } }, props.children));
    }

    // Text box that saves when you leave it or press Enter.
    function NameEdit(props) {
        const [val, setVal] = useState(props.value);
        const [orig, setOrig] = useState(props.value);
        if (props.value !== orig) { setOrig(props.value); setVal(props.value); }
        const commit = () => {
            const v = val.trim();
            if (v && v !== props.value) props.onCommit(v);
            else setVal(props.value);
        };
        return h('input', {
            className: 'tw-text tw-grow', 'data-name-edit': props.id, 'aria-label': 'Name', maxLength: 60, value: val,
            onChange: (e) => setVal(e.target.value), onBlur: commit,
            onKeyDown: (e) => { if (e.key === 'Enter') e.target.blur(); },
        });
    }

    const runSafe = (fn) => (...a) => Promise.resolve().then(() => fn(...a)).catch((e) => toast(e.message || String(e), 'error'));

    const SECTION_IDS = { Performance: 'perf', 'Capacity & train length': 'cap', 'Track & station size': 'size', Costs: 'costs' };
    const SECTION_ORDER = ['costs', 'perf', 'cap', 'size'];
    const DEFAULT_OPEN = { costs: true, perf: true, cap: true, size: true, identity: false, options: false, more: false };
    const FLAG_HELP = {
        'appearance.catenary': 'Looks only.',
        invisible: 'Gone from the menus. Trains already using it keep running.',
    };

    // =============================================================== Edit tab
    function EditTab() {
        const [, bump] = useState(0);
        const refresh = () => bump((n) => n + 1);
        const types = api.trains.getTrainTypes();
        const ids = visibleIds();

        const [unit, setUnit] = useState(goodUnit(prefs.speedUnit));
        const [sel, setSel] = useState(ids[0]);
        const current = types[sel] && !saved.deleted[sel] ? types[sel] : types[ids[0]];
        const curId = current ? current.id : null;
        const [draft, setDraft] = useState(() => (current ? makeDraft(current, goodUnit(prefs.speedUnit)) : null));
        const [sig, setSig] = useState(() => (current ? JSON.stringify(current) : ''));
        const [form, setForm] = useState({ id: '', name: '', base: ids[0] });
        const [io, setIo] = useState('');
        const [focus, setFocus] = useState(null);
        const [hover, setHover] = useState(null);
        const [confirmDel, setConfirmDel] = useState(null);
        const [armed, setArmed] = useState(null);
        const [presetName, setPresetName] = useState('');
        const [costName, setCostName] = useState('');

        // If the type changed underneath us (library apply, delete, ...) reload the form from it.
        const curSig = current ? JSON.stringify(current) : '';
        if (curSig !== sig) { setSig(curSig); setDraft(current ? makeDraft(current, unit) : null); }

        const onRestoreAll = runSafe(async () => {
            const n = await restoreAll();
            toast(n ? `Restored ${plural(n, 'train')}. Restart the game if they don't show in its menus.` : 'Nothing was deleted or hidden', n ? 'success' : 'info');
            refresh();
        });
        if (!current || !draft) return h('div', { className: 'tw-scroll' },
            h('div', { className: 'tw-empty' }, 'No train types to show.'),
            h(Btn, { onClick: onRestoreAll }, 'Restore all trains'),
            note(`The game reports ${plural(Object.keys(types).length, 'train type')}; this mod has ${Object.keys(saved.deleted).length} marked deleted.`));

        const run = runSafe;
        const choose = (id) => { setSel(id); setConfirmDel(null); setDraft(makeDraft(types[id], unit)); };
        const setVal = (path, v) => setDraft((d) => ({ ...d, vals: { ...d.vals, [path]: v } }));
        const setFlag = (path, v) => setDraft((d) => ({ ...d, flags: { ...d.flags, [path]: v } }));
        const isCustom = !!saved.custom[curId];
        const baseSel = ids.indexOf(form.base) >= 0 ? form.base : ids[0];
        const others = ids.filter((id) => id !== curId);

        const isOpen = (id) => (prefs.open && prefs.open[id] !== undefined ? !!prefs.open[id] : DEFAULT_OPEN[id]);
        const toggle = (id) => {
            prefs.open = { ...(prefs.open || {}), [id]: !isOpen(id) };
            store.set('prefs', prefs);
            refresh();
        };

        const changeUnit = (u) => {
            const prev = unit;
            if (u === prev) return;
            setDraft((d) => {
                const vals = { ...d.vals };
                for (const f of ALL_FIELDS) {
                    if (!f.speed) continue;
                    const s = vals[f.path];
                    const n = Number(s);
                    if (s === '' || !isFinite(n)) continue;
                    const cur = getPath(current, f.path);
                    // Untouched value: convert from the exact stored number so nothing drifts.
                    if (cur != null && n === round(cur * SPEED_UNITS[prev].scale)) vals[f.path] = String(round(cur * SPEED_UNITS[u].scale));
                    else vals[f.path] = String(round((n / SPEED_UNITS[prev].scale) * SPEED_UNITS[u].scale));
                }
                return { ...d, vals };
            });
            setUnit(u);
            prefs.speedUnit = u;
            store.set('prefs', prefs);
            notify();
        };

        // ---- what differs from the saved type
        const base = makeDraft(current, unit);
        const valChanged = (path) => {
            const a = String(draft.vals[path]), b = String(base.vals[path]);
            if (a === b) return false;
            return !(a.trim() !== '' && b.trim() !== '' && Number(a) === Number(b));
        };
        const changedIn = (paths) => paths.filter(valChanged).length;
        const identityChanges = ['name', 'description', 'color', 'roofStyle'].filter((k) => draft[k] !== base[k]).length;
        const optionChanges = FLAGS.filter((f) => draft.flags[f.path] !== base.flags[f.path]).length +
            (draft.compat.slice().sort().join() !== base.compat.slice().sort().join() ? 1 : 0);
        const changes = changedIn(ALL_FIELDS.map((f) => f.path)) + identityChanges + optionChanges;

        // ---- actions
        const onApply = run(async () => {
            const res = buildPatch(draft, current, unit);
            if (res.error) return toast(res.error, 'error');
            if (!res.changed) return toast('Nothing changed');
            await applyPatch(curId, res.patch);
            const t = api.trains.getTrainType(curId);
            setDraft(makeDraft(t, unit));
            const fc = fitCheck(t.stats);
            if (fc && fc.level !== 'ok') toast(`Saved "${t.name}", but: ${fc.message}`, 'warning');
            else toast(`Saved "${t.name}"`, 'success');
            refresh();
        });
        const onReset = run(async () => {
            await resetType(curId);
            setDraft(makeDraft(api.trains.getTrainType(curId), unit));
            toast('Restored original values', 'success');
            refresh();
        });
        const onCreate = run(async () => {
            const id = await createType(form.id, form.name, baseSel);
            setForm({ id: '', name: '', base: baseSel });
            choose(id);
            toast(`Created "${id}". Find it in the track and train pickers.`, 'success');
            refresh();
        });
        const onDelete = run(async () => {
            const name = current.name;
            await deleteType(curId);
            setConfirmDel(null);
            toast(`Deleted "${name}". Restore it any time under "Presets, new types & backup".`, 'success');
            refresh();
        });
        const onRestore = run(async (id) => {
            const name = (types[id] && types[id].name) || id;
            await restoreType(id);
            toast(`Restored "${name}"`, 'success');
            refresh();
        });
        const onForget = run(async (id) => {
            if (armed !== id) { setArmed(id); return; }
            await forgetDeleted(id);
            setArmed(null);
            toast('Forgotten. It will not be registered in future sessions.', 'warning');
            refresh();
        });
        const onSavePreset = run(async () => {
            const def = snapshotType(current, draft, unit);
            const nm = presetName.trim() || draft.name || current.name;
            await savePreset(nm, def);
            setPresetName('');
            toast(`Saved "${nm}" to your library. Presets are stored outside your save games.`, 'success');
        });
        const onExport = run(async () => {
            const text = exportJson();
            setIo(text);
            try { await navigator.clipboard.writeText(text); toast('Copied to clipboard', 'success'); } catch (e) { /* textarea still shows it */ }
        });
        const onImport = run(async () => {
            const r = await importJson(io);
            toast(`Imported ${r.custom} custom type(s), ${r.overrides} override(s)`, 'success');
            choose(sel in api.trains.getTrainTypes() ? sel : visibleIds()[0]);
            refresh();
        });

        // ---- cost shortcuts (they only fill the form; Apply & save keeps them)
        const fillCosts = (values, from) => {
            setDraft((d) => draftWithCosts(d, values));
            toast(`Costs filled from ${from}. Press Apply & save to keep them.`);
        };
        const scaleCosts = (k) => setDraft((d) => draftWithScaledCosts(d, k));
        const revertCosts = () => setDraft((d) => {
            const vals = { ...d.vals };
            COST_PATHS.forEach((p) => { vals[p] = base.vals[p]; });
            return { ...d, vals };
        });
        const nowCosts = draftCostValues(draft);
        const matches = (values) => Object.keys(values).every((p) => nowCosts[p] !== undefined && Math.abs(nowCosts[p] - values[p]) < 1e-3);
        const onSaveCostSet = run(async () => {
            const nm = costName.trim() || `${current.name} costs`;
            await saveCostSet(nm, draftCostValues(draft));
            setCostName('');
            toast(`Saved cost set "${nm}"`, 'success');
        });
        const onDropCostSet = run(async (id) => {
            if (armed !== id) { setArmed(id); return; }
            await deleteCostSet(id);
            setArmed(null);
            toast('Cost set deleted');
        });

        // ---- live numbers from what is currently typed
        const typed = (path) => rawVal(draft, path, unit);
        const fit = fitCheck({
            minCars: typed('stats.minCars'),
            maxCars: typed('stats.maxCars'),
            carLength: typed('stats.carLength'),
            maxStationLength: typed('stats.maxStationLength'),
        });
        const tile = (id, label, n, show) => h('div', { key: id, className: 'tw-tile', 'data-tile': id },
            h('b', null, isFinite(n) ? show(n) : '—'), h('span', null, label));
        const maxCars = typed('stats.maxCars');
        const tiles = h('div', { className: 'tw-tiles' },
            tile('length', 'Train length', maxCars * typed('stats.carLength'), (n) => fmt(n) + ' m'),
            tile('speed', 'Top speed', typed('stats.maxSpeed') * SPEED_UNITS[unit].scale, (n) => `${fmt(n)} ${SPEED_UNITS[unit].label}`),
            tile('riders', 'Riders / train', maxCars * typed('stats.capacityPerCar'), (n) => Math.round(n).toLocaleString('en-US')),
            tile('platform', 'Platform', typed('stats.maxStationLength'), (n) => fmt(n) + ' m'),
            tile('price', 'Full train cost', maxCars * typed('stats.carCost'), money));

        const tipPath = focus || hover;

        const field = (f) => {
            const hint = tipPath === f.path ? hintFor(f.path, draft, unit) : null;
            const bad = fit && fit.level !== 'ok' && fit.fields.indexOf(f.path) >= 0;
            const isCost = COST_PATHS.indexOf(f.path) >= 0;
            const n = Number(draft.vals[f.path]);
            const readable = isCost && draft.vals[f.path] !== '' && isFinite(n) && Math.abs(n) >= 1000 ? money(n) : null;
            return h('label', {
                key: f.path, className: 'tw-field', 'data-dirty': valChanged(f.path) ? '1' : undefined, 'data-flag': bad ? fit.level : undefined,
                onMouseEnter: () => setHover(f.path), onMouseLeave: () => setHover(null),
            },
                h('span', { className: 'tw-lab' }, h('span', null, f.label), readable ? h('em', null, readable) : null),
                h('div', { className: 'tw-input' },
                    h('input', {
                        type: 'number', step: 'any', 'data-path': f.path, value: draft.vals[f.path],
                        onChange: (e) => setVal(f.path, e.target.value),
                        onFocus: () => setFocus(f.path),
                        onBlur: () => setFocus(null),
                    }),
                    h('span', { className: f.unit === '$' ? 'u pre' : 'u' }, unitOf(f, unit))),
                hint ? h('div', { role: 'tooltip', className: 'tw-tip' },
                    h('b', null, hint.title),
                    hint.lines.map((l, i) => h('div', { key: i }, l))) : null);
        };

        const costTools = () => {
            const userSets = Object.keys(library.costSets).map((id) => library.costSets[id]).sort((a, b) => (a.saved || 0) - (b.saved || 0));
            return h('div', { key: 'tools', 'data-cost-tools': '1', style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                cap('Quick cost sets · one tap fills every cost'),
                h('div', { className: 'tw-presets' }, COST_SETS.map((s) => h('button', {
                    key: s.id, type: 'button', className: 'tw-preset', 'data-cost-set': s.id, title: s.blurb,
                    'aria-pressed': matches(s.values), onClick: () => fillCosts(s.values, s.name),
                }, h('b', null, s.name), h('small', null, `${money(s.values['stats.carCost'])} per car`)))),
                others.length ? cap('Copy costs from a type') : null,
                others.length ? h('div', { className: 'tw-row' }, others.map((id) => h(Chip, {
                    key: id, 'data-copy-from': id, onClick: () => fillCosts(costsOfType(types[id]), types[id].name),
                }, types[id].name))) : null,
                cap('Scale every cost'),
                h('div', { className: 'tw-row' },
                    [0.5, 0.75, 1.25, 1.5, 2].map((k) => h(Chip, { key: k, 'data-scale': k, onClick: () => scaleCosts(k) }, '×' + k)),
                    changedIn(COST_PATHS) ? h(Btn, { variant: 'outline', sm: true, 'data-cost-revert': '1', onClick: revertCosts }, 'Revert costs') : null),
                cap('My cost sets'),
                userSets.length ? h('div', { className: 'tw-row' }, userSets.map((s) => h('span', { key: s.id, className: 'tw-userset' },
                    h(Chip, { 'data-user-cost-set': s.id, pressed: matches(s.values), onClick: () => fillCosts(s.values, s.name) }, s.name),
                    h('button', { type: 'button', className: 'tw-x', 'aria-label': `Delete cost set ${s.name}`, 'data-drop-cost-set': s.id, onClick: () => onDropCostSet(s.id) }, armed === s.id ? 'sure?' : '×')))) : null,
                h('div', { className: 'tw-row' },
                    h('input', { className: 'tw-text tw-grow', style: { width: 'auto' }, 'data-cost-name': '1', maxLength: 60, placeholder: `${current.name} costs`, value: costName, onChange: (e) => setCostName(e.target.value) }),
                    h(Btn, { variant: 'outline', onClick: onSaveCostSet }, 'Save costs as set')),
                note('Quick sets are rough starter numbers, not the game\'s own. Nothing changes until you press Apply & save.'),
                h('div', { className: 'tw-rule' }));
        };

        const statSections = SECTIONS.slice().sort((a, b) => SECTION_ORDER.indexOf(SECTION_IDS[a.title]) - SECTION_ORDER.indexOf(SECTION_IDS[b.title]))
            .map((s) => {
                const id = SECTION_IDS[s.title];
                const n = changedIn(s.fields.map((f) => f.path));
                return h(Section, { key: id, id, title: s.title, open: isOpen(id), onToggle: () => toggle(id), badge: n ? `${n} edited` : null },
                    id === 'costs' ? costTools() : null,
                    s.note ? note(s.note) : null,
                    h('div', { className: 'tw-grid' }, s.fields.map(field)));
            });

        const textField = (label, key) => h('label', { className: 'tw-field' },
            h('span', { className: 'tw-lab' }, label),
            h('input', { className: 'tw-text', value: draft[key], onChange: (e) => { const v = e.target.value; setDraft((d) => ({ ...d, [key]: v })); } }));

        const identity = h(Section, { id: 'identity', title: 'Name & look', open: isOpen('identity'), onToggle: () => toggle('identity'), hint: 'name, color, roof', badge: identityChanges ? `${identityChanges} edited` : null },
            textField('Name', 'name'),
            textField('Description', 'description'),
            h('div', { className: 'tw-grid' },
                h('label', { className: 'tw-field' }, h('span', { className: 'tw-lab' }, 'Color'),
                    h('input', { type: 'color', className: 'tw-color', value: /^#[0-9a-fA-F]{6}$/.test(draft.color) ? draft.color : '#888888', onChange: (e) => { const v = e.target.value; setDraft((d) => ({ ...d, color: v })); } })),
                h('label', { className: 'tw-field' }, h('span', { className: 'tw-lab' }, 'Roof'),
                    h('select', { className: 'tw-select', value: draft.roofStyle, onChange: (e) => { const v = e.target.value; setDraft((d) => ({ ...d, roofStyle: v })); } },
                        h('option', { value: '' }, 'default'), h('option', { value: 'rounded' }, 'rounded'), h('option', { value: 'boxy' }, 'boxy')))));

        const options = h(Section, { id: 'options', title: 'Options', open: isOpen('options'), onToggle: () => toggle('options'), hint: 'street running, track sharing', badge: optionChanges ? `${optionChanges} edited` : null },
            FLAGS.map((f) => h('label', { key: f.path, className: 'tw-check' },
                h('input', { type: 'checkbox', 'data-flag-path': f.path, checked: !!draft.flags[f.path], onChange: (e) => setFlag(f.path, e.target.checked) }),
                h('span', null, f.label, FLAG_HELP[f.path] ? h('span', { className: 'tw-note' }, ' · ' + FLAG_HELP[f.path]) : null))),
            cap('Can share track with'),
            others.length === 0 ? note('No other types') : h('div', { className: 'tw-row' }, others.map((id) => {
                const on = draft.compat.indexOf(id) >= 0;
                return h(Chip, { key: id, 'data-compat': id, pressed: on, onClick: () => setDraft((d) => ({ ...d, compat: on ? d.compat.filter((x) => x !== id) : d.compat.concat(id) })) }, (on ? '✓ ' : '') + types[id].name);
            })));

        const deletedIds = Object.keys(saved.deleted);
        const more = h(Section, { id: 'more', title: 'Presets, new types & backup', open: isOpen('more'), onToggle: () => toggle('more'), badge: deletedIds.length ? `${deletedIds.length} deleted` : null },
            h(Btn, { variant: 'outline', onClick: onRestoreAll }, 'Restore all trains'),
            cap('Save to library'),
            note('Saves what the form shows right now as a preset. Presets live outside your save games.'),
            h('div', { className: 'tw-row' },
                h('input', { className: 'tw-text tw-grow', style: { width: 'auto' }, 'data-preset-name': '1', maxLength: 60, placeholder: draft.name || 'Preset name', value: presetName, onChange: (e) => setPresetName(e.target.value) }),
                h(Btn, { onClick: onSavePreset }, 'Save preset')),
            h('div', { className: 'tw-rule' }),
            cap('New train type'),
            note('Copies an existing type, then you edit the copy.'),
            h('div', { className: 'tw-grid' },
                h('input', { className: 'tw-text', placeholder: 'id (e.g. bullet-express)', value: form.id, onChange: (e) => setForm({ ...form, id: e.target.value.toLowerCase() }) }),
                h('input', { className: 'tw-text', placeholder: 'Display name', value: form.name, onChange: (e) => setForm({ ...form, name: e.target.value }) })),
            h('div', { className: 'tw-row' },
                h('select', { className: 'tw-select tw-grow', 'aria-label': 'Based on', value: baseSel, onChange: (e) => setForm({ ...form, base: e.target.value }) },
                    ids.map((id) => h('option', { key: id, value: id }, `Based on: ${types[id].name}`))),
                h(Btn, { onClick: onCreate }, 'Create type')),
            deletedIds.length ? h('div', { 'data-deleted-list': '1', style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                h('div', { className: 'tw-rule' }),
                cap('Deleted types'),
                deletedIds.map((id) => {
                    const e = saved.deleted[id];
                    const nm = (types[id] && types[id].name) || (e.def && e.def.name) || id;
                    return h('div', { key: id, 'data-deleted': id, className: 'tw-row' },
                        h('span', { className: 'tw-grow' }, `${nm} (${id})`),
                        h(Btn, { variant: 'outline', sm: true, onClick: () => onRestore(id) }, 'Restore'),
                        e.custom ? h(Btn, { variant: 'danger', sm: true, title: 'Drops the saved definition. Saves still using this type may fall back to another type.', onClick: () => onForget(id) }, armed === id ? 'Really forget?' : 'Forget forever') : null);
                })) : null,
            h('div', { className: 'tw-rule' }),
            cap('Share / backup'),
            h('textarea', { className: 'tw-area', rows: 4, placeholder: 'Export fills this box; paste a Train Workshop export here and press Import.', value: io, onChange: (e) => setIo(e.target.value) }),
            h('div', { className: 'tw-row' }, h(Btn, { variant: 'outline', onClick: onExport }, 'Export'), h(Btn, { variant: 'outline', onClick: onImport }, 'Import')));

        const used = confirmDel === curId ? countTrainsUsing(curId) : null;
        const tags = [curId, isCustom ? 'custom' : 'built-in'];
        if (current.invisible) tags.push('hidden');
        if (!isCustom && saved.overrides[curId]) tags.push('edited');

        return h('div', { className: 'tw-inner' },
            h('div', { className: 'tw-scroll' },
                h('div', { className: 'tw-card' },
                    h('div', { className: 'tw-row' },
                        h('span', { className: 'tw-swatch', style: { background: draft.color } }),
                        h('select', { className: 'tw-select tw-typesel tw-grow', 'aria-label': 'Train type', value: curId, onChange: (e) => choose(e.target.value) },
                            ids.map((id) => {
                                const fc = fitCheck(types[id].stats);
                                return h('option', { key: id, value: id }, `${fc && fc.level !== 'ok' ? '⚠ ' : ''}${types[id].name}${saved.custom[id] ? ' (custom)' : ''}${types[id].invisible ? ' [hidden]' : ''}`);
                            })),
                        h('div', { className: 'tw-seg', role: 'group', 'aria-label': 'Speed units' },
                            Object.keys(SPEED_UNITS).map((u) => h('button', { key: u, type: 'button', 'data-unit': u, 'aria-pressed': unit === u, onClick: () => changeUnit(u) }, SPEED_UNITS[u].label)))),
                    h('div', { className: 'tw-row tw-between' },
                        h('span', { className: 'tw-note' }, tags.join(' · ')),
                        h('span', { className: 'tw-row' },
                            !isCustom && saved.overrides[curId] ? h(Btn, { variant: 'outline', sm: true, onClick: onReset, title: 'Undo all saved changes to this type' }, 'Reset to original') : null,
                            h(Btn, { variant: 'danger', sm: true, onClick: () => setConfirmDel(curId), title: 'Hide this type everywhere and remove it from the editor' }, 'Delete type…')))),

                confirmDel === curId ? h('div', { 'data-confirm-delete': curId, className: 'tw-danger' },
                    h('b', null, `Delete "${current.name}"?`),
                    h('div', null, 'It disappears from every picker and from this editor. The game has no remove call, so the type stays registered but hidden; that keeps saves that use it working.'),
                    used ? h('div', null, `${plural(used, 'train')} in your current game use it. They keep running.`) : null,
                    h('div', { className: 'tw-row' },
                        h(Btn, { variant: 'danger', onClick: onDelete }, 'Yes, delete'),
                        h(Btn, { variant: 'outline', onClick: () => setConfirmDel(null) }, 'Cancel'))) : null,

                tiles,
                fit && fit.level === 'ok' ? h('div', { 'data-fit': 'ok', className: 'tw-ok' }, '✓ ' + fit.message) : null,

                statSections,
                identity,
                options,
                more,
                note('Click or hover a number to see what real-world train it resembles. Changes also affect trains already running.')),

            fit && fit.level !== 'ok' ? h('div', { className: 'tw-alert' },
                h('div', { 'data-fit': fit.level, className: 'tw-banner' },
                    h('b', null, (fit.level === 'error' ? '⛔ ' : '⚠ ') + 'Trains won\'t fit the platforms'),
                    h('div', null, fit.message),
                    h('div', { className: 'tw-row' },
                        h(Btn, { variant: 'outline', sm: true, onClick: () => setVal('stats.maxStationLength', String(fit.fixes.stationLength)) }, `Set max platform to ${fit.fixes.stationLength} m`),
                        fit.fixes.maxCars ? h(Btn, { variant: 'outline', sm: true, onClick: () => setVal('stats.maxCars', String(fit.fixes.maxCars)) }, `Limit max cars to ${fit.fixes.maxCars}`) : null))) : null,

            h('div', { className: 'tw-bar' },
                h('span', { className: 'tw-status', 'data-status': changes ? 'dirty' : 'clean' }, changes ? `● ${plural(changes, 'unsaved change')}` : '✓ All changes saved'),
                h(Btn, { variant: 'outline', onClick: () => setDraft(makeDraft(current, unit)) }, 'Revert edits'),
                h(Btn, { onClick: onApply }, 'Apply & save')));
    }

    // ============================================================ Library tab
    function LibraryTab() {
        const types = api.trains.getTrainTypes();
        const ids = visibleIds();
        const [target, setTarget] = useState(ids[0]);
        const [newGroup, setNewGroup] = useState('');
        const [io, setIo] = useState('');
        const [armedDel, setArmedDel] = useState(null);
        const tgt = ids.indexOf(target) >= 0 ? target : ids[0];
        const unit = goodUnit(prefs.speedUnit);
        const run = runSafe;

        const byAge = (a, b) => (a.saved || 0) - (b.saved || 0);
        const presets = Object.keys(library.presets).map((id) => library.presets[id]).sort(byAge);
        const groups = Object.keys(library.groups).map((id) => library.groups[id]);
        const costSets = Object.keys(library.costSets).map((id) => library.costSets[id]).sort(byAge);
        const isInstalled = (pid) => installedTypeIds(pid).length > 0;

        const installMsg = (r) => {
            const bits = [];
            if (r.installed) bits.push(`installed ${r.installed}`);
            if (r.restored) bits.push(`restored ${r.restored}`);
            if (r.already) bits.push(`${r.already} already installed`);
            if (r.failed) bits.push(`${r.failed} failed`);
            return bits.length ? bits.join(', ') : 'nothing to install';
        };

        const presetRow = (p) => {
            const s = (p.def && p.def.stats) || {};
            const u = SPEED_UNITS[unit];
            const sum = [
                s.maxCars && s.carLength ? `${s.maxCars} × ${fmt(s.carLength)} m` : null,
                typeof s.maxSpeed === 'number' ? `${fmt(s.maxSpeed * u.scale)} ${u.label}` : null,
                typeof s.maxStationLength === 'number' ? `platform ${fmt(s.maxStationLength)} m` : null,
                typeof s.carCost === 'number' ? `${money(s.carCost)} per car` : null,
            ].filter(Boolean).join(' · ');
            const inGroups = groups.filter((g) => g.presetIds.indexOf(p.id) >= 0);
            const addable = groups.filter((g) => g.presetIds.indexOf(p.id) < 0);
            const fc = fitCheck(s);
            return h('div', { key: p.id, 'data-preset': p.id, className: 'tw-card' },
                h('div', { className: 'tw-row' },
                    h('span', { className: 'tw-swatch', style: { background: (p.def.appearance && p.def.appearance.color) || '#888' } }),
                    h(NameEdit, { id: p.id, value: p.name, onCommit: run((v) => renamePreset(p.id, v)) })),
                h('div', { className: 'tw-note' }, sum),
                h('div', { className: 'tw-pills' },
                    fc && fc.level !== 'ok' ? h('span', { className: 'tw-pill warn' }, '⚠ trains longer than platform') : null,
                    isInstalled(p.id) ? h('span', { className: 'tw-pill ok' }, 'installed') : null,
                    inGroups.length ? h('span', { className: 'tw-pill' }, `in ${inGroups.map((g) => g.name).join(', ')}`) : null),
                h('div', { className: 'tw-row' },
                    h(Btn, { sm: true, onClick: run(async () => {
                        const r = await installPreset(p.id);
                        toast(r.status === 'already' ? `"${p.name}" is already installed as ${r.id}` : `${r.status === 'restored' ? 'Restored' : 'Installed'} "${p.name}" as ${r.id}`, r.status === 'already' ? 'info' : 'success');
                    }) }, 'Install as new type'),
                    h(Btn, { variant: 'outline', sm: true, title: 'Copy this preset\'s stats, costs and colors onto the target type above', onClick: run(async () => {
                        await applyPresetToType(p.id, tgt);
                        toast(`Applied "${p.name}" to ${types[tgt].name}`, 'success');
                    }) }, 'Apply to target'),
                    h(Btn, { variant: 'danger', sm: true, onClick: run(async () => {
                        if (armedDel !== p.id) { setArmedDel(p.id); return; }
                        await deletePreset(p.id);
                        setArmedDel(null);
                        toast('Preset deleted');
                    }) }, armedDel === p.id ? 'Really delete?' : 'Delete preset')),
                addable.length ? h('select', {
                    className: 'tw-select', 'aria-label': 'Add to group', value: '',
                    onChange: (e) => { const gid = e.target.value; if (gid) run(() => addToGroup(gid, p.id))(); },
                }, h('option', { value: '' }, 'Add to group…'), addable.map((g) => h('option', { key: g.id, value: g.id }, g.name))) : null);
        };

        const groupRow = (g) => {
            const members = g.presetIds.map((pid) => library.presets[pid]).filter(Boolean);
            const installedN = members.filter((p) => isInstalled(p.id)).length;
            return h('div', { key: g.id, 'data-group': g.id, className: 'tw-card' },
                h('div', { className: 'tw-row' }, h(NameEdit, { id: g.id, value: g.name, onCommit: run((v) => renameGroup(g.id, v)) })),
                h('div', { className: 'tw-note' }, `${plural(members.length, 'preset')}, ${installedN} installed`),
                members.length === 0 ? note('Empty. Use "Add to group…" on a preset above.') :
                    members.map((p) => h('div', { key: p.id, 'data-member': p.id, className: 'tw-row tw-between' },
                        h('span', null, p.name),
                        h(Btn, { variant: 'outline', sm: true, title: 'Remove from group', 'aria-label': `Remove ${p.name} from group`, onClick: run(() => removeFromGroup(g.id, p.id)) }, '×'))),
                h('div', { className: 'tw-row' },
                    h(Btn, { sm: true, onClick: run(async () => { const r = await installGroup(g.id); toast(`${g.name}: ${installMsg(r)}`, r.failed ? 'warning' : 'success'); }) }, 'Install all'),
                    h(Btn, { variant: 'outline', sm: true, title: 'Deletes the types that were installed from this group', onClick: run(async () => { const n = await removeGroupTypes(g.id); toast(`${g.name}: removed ${plural(n, 'type')}`, 'success'); }) }, 'Remove installed'),
                    h(Btn, { variant: 'outline', sm: true, onClick: run(async () => { setIo(exportLibrary(g.id)); toast('Group export is in the box at the bottom'); }) }, 'Export group'),
                    h(Btn, { variant: 'danger', sm: true, onClick: run(async () => { await deleteGroup(g.id); toast('Group deleted. Its presets are still in the library.'); }) }, 'Delete group')));
        };

        const costRow = (c) => h('div', { key: c.id, 'data-library-cost-set': c.id, className: 'tw-row tw-between' },
            h('span', { className: 'tw-grow' }, h('b', null, c.name),
                h('span', { className: 'tw-note' }, typeof c.values['stats.carCost'] === 'number' ? ` · ${money(c.values['stats.carCost'])} per car` : '')),
            h(Btn, { variant: 'danger', sm: true, onClick: run(async () => {
                if (armedDel !== c.id) { setArmedDel(c.id); return; }
                await deleteCostSet(c.id);
                setArmedDel(null);
                toast('Cost set deleted');
            }) }, armedDel === c.id ? 'Really delete?' : 'Delete'));

        return h('div', { className: 'tw-inner' }, h('div', { className: 'tw-scroll' },
            note('Presets are saved in this mod\'s own storage, not in your save games. They change nothing in a game until you install or apply them.'),

            cap('Target for "Apply to target"'),
            h('select', { className: 'tw-select', 'aria-label': 'Target type', value: tgt, onChange: (e) => setTarget(e.target.value) },
                ids.map((id) => h('option', { key: id, value: id }, types[id].name))),

            cap(`Presets (${presets.length})`),
            presets.length === 0 ? h('div', { 'data-empty': 'presets', className: 'tw-empty' }, 'No presets yet. On the Edit tab, tune a train and press "Save preset".') : presets.map(presetRow),

            cap(`Groups (${groups.length})`),
            h('div', { className: 'tw-row' },
                h('input', { className: 'tw-text tw-grow', style: { width: 'auto' }, 'data-new-group': '1', maxLength: 60, placeholder: 'New group name (e.g. Bullet network)', value: newGroup, onChange: (e) => setNewGroup(e.target.value) }),
                h(Btn, { variant: 'outline', onClick: run(async () => { await createGroup(newGroup); setNewGroup(''); }) }, 'Create group')),
            groups.length === 0 ? h('div', { 'data-empty': 'groups', className: 'tw-empty' }, 'Groups bundle presets so you can install a whole fleet in one click.') : groups.map(groupRow),

            cap(`Cost sets (${costSets.length})`),
            costSets.length ? h('div', { className: 'tw-card' }, costSets.map(costRow)) : note('Save your own from the Costs section on the Edit tab.'),

            cap('Library backup'),
            h('textarea', { className: 'tw-area', 'data-library-io': '1', rows: 4, placeholder: 'Export fills this box; paste a library export here and press Import.', value: io, onChange: (e) => setIo(e.target.value) }),
            h('div', { className: 'tw-row' },
                h(Btn, { variant: 'outline', onClick: run(async () => {
                    const text = exportLibrary();
                    setIo(text);
                    try { await navigator.clipboard.writeText(text); toast('Library copied to clipboard', 'success'); } catch (e) { /* textarea still shows it */ }
                }) }, 'Export library'),
                h(Btn, { variant: 'outline', onClick: run(async () => {
                    const r = await importLibrary(io);
                    toast(`Imported ${plural(r.presets, 'preset')}, ${plural(r.groups, 'group')} and ${plural(r.costSets, 'cost set')}`, 'success');
                }) }, 'Import library'))));
    }

    // ====================================================== Transit corner tab
    function TriviaTab() {
        const [kind, setKind] = useState('all');
        const [pos, setPos] = useState(() => Math.floor(Math.random() * TRIVIA.length));
        const scroller = React.useRef(null);
        const list = kind === 'all' ? TRIVIA : TRIVIA.filter((x) => x.k === kind);
        const i = ((pos % list.length) + list.length) % list.length;
        const item = list[i];
        const badge = (k) => h('span', { className: 'tw-kind', 'data-k': k }, KIND_LABEL[k]);
        const names = { all: 'All', tip: 'Tips', engineering: 'Engineering', history: 'History', fact: 'Facts', quote: 'Quotes' };

        return h('div', { className: 'tw-inner' }, h('div', { className: 'tw-scroll', 'data-trivia': '1', ref: scroller },
            h('div', { className: 'tw-row' }, Object.keys(names).map((k) => h(Chip, { key: k, 'data-kind-filter': k, pressed: kind === k, onClick: () => { setKind(k); setPos(0); } }, names[k]))),
            h('div', { className: 'tw-feature', 'data-feature': '1' },
                badge(item.k),
                h('div', { className: 'tw-saying' }, item.k === 'quote' ? `“${item.t}”` : item.t),
                item.by ? h('div', { className: 'tw-note' }, '— ' + item.by) : null,
                h('div', { className: 'tw-row tw-between' },
                    h('span', { className: 'tw-row' },
                        h(Btn, { variant: 'outline', sm: true, onClick: () => setPos(i - 1) }, '‹ Prev'),
                        h(Btn, { variant: 'outline', sm: true, onClick: () => setPos(i + 1) }, 'Next ›'),
                        h(Btn, { sm: true, onClick: () => setPos(i + 1 + Math.floor(Math.random() * Math.max(1, list.length - 1))) }, 'Surprise me')),
                    h('span', { className: 'tw-note', 'data-counter': '1' }, `${i + 1} / ${list.length}`))),
            cap('Browse'),
            list.map((x, n) => h('button', {
                key: x.t, type: 'button', className: 'tw-entry', 'data-entry': n, 'aria-current': n === i,
                onClick: () => { setPos(n); if (scroller.current) scroller.current.scrollTop = 0; },
            }, badge(x.k), h('span', null, x.t)))));
    }

    // ============================================================== wrapper
    function Workshop(props) {
        const [tab, setTab] = useState('edit');
        const [v, setV] = useState(0);
        useEffect(() => {
            const fn = () => setV((n) => n + 1);
            listeners.add(fn);
            return () => { listeners.delete(fn); };
        }, []);
        const tallest = props && props.height ? props.height : 640;
        const count = Object.keys(library.presets).length;
        const tabBtn = (id, label) => h('button', {
            key: id, type: 'button', role: 'tab', className: 'tw-tab', 'data-tab': id, 'aria-selected': tab === id, onClick: () => setTab(id),
        }, label);
        // All panes stay mounted so unsaved edits survive switching tabs.
        const pane = (id, child) => h('div', { className: 'tw-pane', 'data-pane': id, style: { display: tab === id ? 'flex' : 'none' } }, child);
        return h('div', { className: 'tw', style: { maxHeight: tallest } },
            h('style', null, CSS),
            h('div', { className: 'tw-tabs', role: 'tablist' },
                tabBtn('edit', 'Edit'), tabBtn('library', count ? `Library (${count})` : 'Library'), tabBtn('trivia', 'Transit corner')),
            pane('edit', h(EditTab, { version: v })),
            pane('library', h(LibraryTab, { version: v })),
            pane('trivia', h(TriviaTab)),
            h('div', { className: 'tw-credit' }, 'Editor by Lezpllz, with Claude'));
    }

    // ----------------------------------------------------------------- start
    api.ui.addFloatingPanel({
        id: 'train-workshop',
        icon: 'Train',
        title: 'Train Workshop',
        tooltip: 'Edit and add train types',
        defaultWidth: 520,
        defaultHeight: 680,
        minWidth: 340,
        minHeight: 320,
        render: Workshop,
    });

    api.hooks.onGameInit(() => {
        applySaved();
        const bad = fitProblems();
        if (bad.length) {
            toast(`${plural(bad.length, 'train type')} (${bad.join(', ')}) ${bad.length === 1 ? 'has' : 'have'} trains longer than the longest platform. Open Train Workshop for details.`, 'warning');
        }
    });

    store.get('saved', null).then((s) => {
        saved = normSaved(s);
        applySaved();
        console.log(`[Train Workshop] loaded: ${Object.keys(saved.custom).length} custom type(s), ${Object.keys(saved.overrides).length} override(s), ${Object.keys(saved.deleted).length} deleted`);
        notify();
    });
    store.get('library', null).then((l) => {
        library = normLibrary(l);
        console.log(`[Train Workshop] library: ${Object.keys(library.presets).length} preset(s), ${Object.keys(library.groups).length} group(s), ${Object.keys(library.costSets).length} cost set(s)`);
        notify();
    });
    store.get('prefs', null).then((p) => {
        if (p && isObj(p)) {
            prefs = { speedUnit: goodUnit(p.speedUnit), open: isObj(p.open) ? p.open : {} };
            notify();
        }
    });

    window.TrainWorkshop = {
        applyPatch, createType, resetType, exportJson, importJson, fitCheck, hintFor, makeDraft, buildPatch,
        deleteType, restoreType, restoreAll, forgetDeleted, countTrainsUsing, visibleIds,
        savePreset, snapshotType, renamePreset, deletePreset, createGroup, renameGroup, deleteGroup, addToGroup, removeFromGroup,
        installPreset, installGroup, removeGroupTypes, applyPresetToType, exportLibrary, importLibrary,
        saveCostSet, deleteCostSet, draftWithCosts, draftWithScaledCosts, draftCostValues, costsOfType, COST_SETS, TRIVIA,
        getLibrary: () => clone(library), getSaved: () => clone(saved),
    };
})();
