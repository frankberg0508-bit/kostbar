(() => {
    if (location.origin !== 'https://beispiel.de' || !document.body?.classList.contains('heute-theme')) return null;
    const bilanz = document.querySelector('.heute-bilanz');
    if (!bilanz) return null;

    const basis = getComputedStyle(document.body);
    const karte = getComputedStyle(bilanz);
    const kartenRechteck = bilanz.getBoundingClientRect();
    const seitenRechteck = document.body.getBoundingClientRect();
    if (kartenRechteck.width <= 0 || kartenRechteck.height <= 0) return null;
    const farbProbe = document.createElement('canvas');
    farbProbe.width = farbProbe.height = 1;
    const probe = farbProbe.getContext('2d', { willReadFrequently: true });
    const rgba = farbe => {
        if (!CSS.supports('color', farbe)) return null;
        probe.clearRect(0, 0, 1, 1);
        probe.fillStyle = farbe;
        probe.fillRect(0, 0, 1, 1);
        return Array.from(probe.getImageData(0, 0, 1, 1).data);
    };
    const rgb = (farbe, minAlpha = 255) => {
        const wert = rgba(farbe);
        return wert && wert[3] >= minAlpha ? (wert[0] << 16) | (wert[1] << 8) | wert[2] : null;
    };
    const token = name => rgb(karte.getPropertyValue(name).trim());

    // CSS trennt Ebenen und Stopps per Komma. Kommas in rgb()/color() gehören zum Farbwert.
    const teile = wert => {
        const liste = [];
        let tiefe = 0;
        let anfang = 0;
        for (let i = 0; i < wert.length; i++) {
            if (wert[i] === '(') tiefe++;
            if (wert[i] === ')') tiefe--;
            if (wert[i] === ',' && tiefe === 0) {
                liste.push(wert.slice(anfang, i).trim());
                anfang = i + 1;
            }
        }
        return [...liste, wert.slice(anfang).trim()];
    };
    const mischen = (unten, oben) => {
        const alpha = oben[3] / 255;
        return unten.map((kanal, i) => kanal * (1 - alpha) + oben[i] * alpha);
    };
    const abstand = (wert, seite) => wert.endsWith('%') ? Number.parseFloat(wert) * seite / 100 : Number.parseFloat(wert);

    // color-mix() loest der Canvas nicht auf: die Akzent-Ebene der Tagesbilanz
    // fiele dadurch weg und das Widget bliebe neutral grau. Deshalb wird der
    // Fall "color-mix(in srgb, <farbe> <anteil>%, transparent)" hier selbst gerechnet.
    function loeseColorMix(wert) {
        let text = wert;
        for (let start = text.indexOf('color-mix('); start >= 0; start = text.indexOf('color-mix(', start + 1)) {
            let tiefe = 0;
            let ende = -1;
            for (let i = start + 'color-mix'.length; i < text.length; i++) {
                if (text[i] === '(') tiefe++;
                else if (text[i] === ')' && --tiefe === 0) { ende = i; break; }
            }
            if (ende < 0) return wert;
            const innen = text.slice(start + 'color-mix('.length, ende);
            const liste = innen.split(/,(?![^(]*\))/).map(teil => teil.trim());
            const treffer = /^(.*?)\s+(-?[\d.]+)%$/.exec(liste[1] || '');
            const offen = liste[2] || '';
            if (!treffer || !/^(transparent|rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\))$/i.test(offen)) return wert;
            const roh = treffer[1].replace(/^var\(\s*(--[\w-]+)\s*\)$/, (m, name) => basis.getPropertyValue(name).trim());
            const farbe = rgba(roh);
            if (!farbe) return wert;
            const anteil = Math.max(0, Math.min(100, Number(treffer[2]))) / 100;
            text = text.slice(0, start) + `rgba(${farbe[0]},${farbe[1]},${farbe[2]},${anteil})` + text.slice(ende + 1);
        }
        return text;
    }

    function farbverlauf(ebene, { width, height }) {
        // Auch var(--x) kann der Canvas nicht aufloesen. Ohne das faellt die Grundfarbe
        // der Kachel weg und nur der weisse Schleier bleibt uebrig.
        ebene = ebene.replace(/var\(\s*(--[\w-]+)\s*\)/g, (treffer, name) =>
            karte.getPropertyValue(name).trim() || basis.getPropertyValue(name).trim() || treffer);
        ebene = loeseColorMix(ebene);
        const match = /^(linear|radial)-gradient\((.*)\)$/.exec(ebene);
        if (!match) return null;
        const argumente = teile(match[2]);
        let position;
        let laenge;
        if (match[1] === 'linear') {
            const winkel = /^(-?[\d.]+)deg$/.exec(argumente[0]);
            if (winkel) argumente.shift();
            const bogen = (winkel ? Number(winkel[1]) : 180) * Math.PI / 180;
            const dx = Math.sin(bogen), dy = -Math.cos(bogen);
            laenge = Math.abs(dx) * width + Math.abs(dy) * height;
            position = (x, y) => .5 + ((x - width / 2) * dx + (y - height / 2) * dy) / laenge;
        } else {
            // Berechnetes CSS kann die Standardform „ellipse“ vor „at“ weglassen.
            const richtung = /^(?:(.*?)\s+)?at\s+(\S+)\s+(\S+)$/.exec(argumente[0]);
            const form = richtung ? richtung[1] ?? '' : argumente[0];
            const groesse = /^([\d.]+(?:%|px)) ([\d.]+(?:%|px))$/.exec(form);
            if (richtung || form === 'ellipse' || form === 'circle' || groesse) argumente.shift();
            const x0 = abstand(richtung?.[2] ?? '50%', width);
            const y0 = abstand(richtung?.[3] ?? '50%', height);
            if (!Number.isFinite(x0) || !Number.isFinite(y0)) return null;
            const dx = Math.max(x0, width - x0), dy = Math.max(y0, height - y0);
            const kreis = form.startsWith('circle');
            const rx = groesse ? abstand(groesse[1], width) : kreis ? Math.hypot(dx, dy) : dx * Math.SQRT2;
            const ry = groesse ? abstand(groesse[2], height) : kreis ? rx : dy * Math.SQRT2;
            if (!(rx > 0) || !(ry > 0)) return null;
            laenge = rx;
            position = (x, y) => Math.hypot((x - x0) / rx, (y - y0) / ry);
        }

        const stopps = argumente.map(wert => {
            const treffer = /^(.*?)(?:\s+(-?[\d.]+)(%|px))?$/.exec(wert);
            const farbe = rgba(treffer[1]);
            const ort = treffer[3] === '%' ? Number(treffer[2]) / 100 :
                treffer[3] === 'px' ? Number(treffer[2]) / laenge : null;
            return { ort, farbe };
        });
        if (stopps.length < 2 || stopps.some(stopp => !stopp.farbe)) return null;
        stopps[0].ort ??= 0;
        stopps.at(-1).ort ??= 1;
        for (let i = 1; i < stopps.length; i++) {
            if (stopps[i].ort == null) {
                const ende = stopps.findIndex((stopp, index) => index > i && stopp.ort != null);
                stopps[i].ort = stopps[i - 1].ort + (stopps[ende].ort - stopps[i - 1].ort) / (ende - i + 1);
            }
            stopps[i].ort = Math.max(stopps[i].ort, stopps[i - 1].ort);
        }
        return (x, y) => {
            const ort = position(x, y);
            if (ort <= stopps[0].ort) return stopps[0].farbe;
            const index = stopps.findIndex(stopp => stopp.ort >= ort);
            if (index < 0) return stopps.at(-1).farbe;
            const a = stopps[index - 1], b = stopps[index];
            const t = (ort - a.ort) / (b.ort - a.ort);
            const alpha = a.farbe[3] * (1 - t) + b.farbe[3] * t;
            if (alpha === 0) return [0, 0, 0, 0];
            return [...a.farbe.slice(0, 3).map((kanal, i) =>
                (kanal * a.farbe[3] * (1 - t) + b.farbe[i] * b.farbe[3] * t) / alpha), alpha];
        };
    }

    function hintergrund(stil, rechteck) {
        const farbe = rgba(stil.backgroundColor);
        const ebenen = teile(stil.backgroundImage).reverse()
            .map(ebene => farbverlauf(ebene, rechteck)).filter(Boolean);
        return (unten, x, y) => {
            const grund = farbe ? mischen(unten, farbe) : unten;
            return ebenen.reduce((pixel, verlauf) => mischen(pixel, verlauf(x, y)), grund);
        };
    }

    // Die Tagesbilanz ist halbtransparent. Unter ihren Verläufen liegt der
    // Seitenhintergrund an der tatsächlichen Position der Kachel.
    const seite = hintergrund(basis, seitenRechteck);
    const tagesbilanz = hintergrund(karte, kartenRechteck);
    const seitenGrund = rgba(basis.getPropertyValue('--bg').trim())?.slice(0, 3) ?? [15, 16, 19];
    const versatzX = kartenRechteck.left - seitenRechteck.left;
    const versatzY = kartenRechteck.top - seitenRechteck.top;
    const raster = 16;
    const pixel = Array.from({ length: raster * raster }, (_, index) => {
        const x = (index % raster + 0.5) * kartenRechteck.width / raster;
        const y = (Math.floor(index / raster) + 0.5) * kartenRechteck.height / raster;
        const grund = seite(seitenGrund, versatzX + x, versatzY + y);
        const [rot, gruen, blau] = tagesbilanz(grund, x, y).map(Math.round);
        return (rot << 16) | (gruen << 8) | blau;
    });

    const wasser = bilanz.querySelector('.heute-wasser-regler');
    return [pixel[raster * 8 + 8], token('--bg'), token('--ink'), token('--ink-2'), token('--accent'),
        token('--accent-2'), token('--bad'), wasser ? rgb(getComputedStyle(wasser, '::before').borderTopColor, 64) : null, pixel];
})()
