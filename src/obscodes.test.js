import { parseObsCodesText, searchObsCodes, nearbyObsCodes, samplingFromInstrument } from './utils/obscodes';
import { deriveInstrument } from './components/SetupWizard';

const sample = `<pre>
Code  Long.   cos      sin    Name
000   0.0000 0.62411 +0.77873 Greenwich
K78   9.853560.718987+0.692718iota Scorpii Observatory, La Spezia
M17   9.809220.719163+0.692525SN1572 Tycho Observatory, La Spezia
250                           Hubble Space Telescope
</pre>`;

describe('parseObsCodesText', () => {
  const list = parseObsCodesText(sample);

  it('reads fixed-width lines, including ones with no spaces between numbers', () => {
    expect(list.map((o) => o.code)).toEqual(['000', 'K78', 'M17']);
    const k78 = list.find((o) => o.code === 'K78');
    expect(k78.name).toBe('iota Scorpii Observatory, La Spezia');
    expect(k78.longitude).toBeCloseTo(9.85356, 4);
    // geodetic latitude, as on maps: La Spezia is at about 44.1° N
    expect(k78.latitude).toBeCloseTo(44.12, 1);
  });

  it('skips space telescopes and other codes without coordinates', () => {
    expect(list.find((o) => o.code === '250')).toBeUndefined();
  });

  it('searches by code first, then by name', () => {
    expect(searchObsCodes(list, 'k7').map((o) => o.code)).toEqual(['K78']);
    expect(searchObsCodes(list, 'spezia').map((o) => o.code)).toEqual(['K78', 'M17']);
    expect(searchObsCodes(list, '  ')).toEqual([]);
  });
});

describe('instrument maths', () => {
  it('computes sampling from pixel size and focal length', () => {
    // 3.76 µm at 1000 mm is about 0.776"/px
    expect(samplingFromInstrument(3.76, 1000)).toBeCloseTo(0.7756, 3);
    expect(samplingFromInstrument('', 1000)).toBeUndefined();
  });

  it('derives the field of view from the sensor size', () => {
    const r = deriveInstrument({ instrumentMode: 'specs', focal: 1000, pixel: 3.76, sensorW: 6248, sensorH: 4176 });
    expect(r.fovW * 60).toBeCloseTo(80.8, 0); // arcmin
    expect(r.fovH * 60).toBeCloseTo(54.0, 0);
  });

  it('accepts sampling and field given directly in arcmin', () => {
    const r = deriveInstrument({ instrumentMode: 'direct', sampling: '1.05', fovWArcmin: '42', fovHArcmin: '35' });
    expect(r.sampling).toBe(1.05);
    expect(r.fovW).toBeCloseTo(0.7, 5);
    expect(r.fovH).toBeCloseTo(35 / 60, 5);
  });
});

describe('loose search and nearby observatories', () => {
  const list = parseObsCodesText(`${sample}
126   9.790150.718943+0.692828Monte Viseggi L. Zannoni Observatory
R95   9.790450.718941+0.692828Fiammetta Observatory, La Spezia
`);

  it('ignores doubled letters, case and accents', () => {
    expect(searchObsCodes(list, 'zanoni').map((o) => o.code)).toEqual(['126']);
    expect(searchObsCodes(list, 'VISEGGI zannoni').map((o) => o.code)).toEqual(['126']);
  });

  it('lists observatories close to the chosen one, nearest first', () => {
    const k78 = list.find((o) => o.code === 'K78');
    const near = nearbyObsCodes(list, k78.latitude, k78.longitude, 25, 'K78');
    expect(near.map((o) => o.code)).toEqual(expect.arrayContaining(['126', 'R95', 'M17']));
    expect(near.map((o) => o.code)).not.toContain('000');
    expect(near[0].km).toBeLessThanOrEqual(near[near.length - 1].km);
  });
});
