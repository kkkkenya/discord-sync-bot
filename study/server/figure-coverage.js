// Which diagrams each unit needs, and which of them Crux can draw (owner, 2026-12-10: the checks must work for every
// unit, 5th year included: aerospace structures, dynamics, ...). Pure. The hub's unit list has titles only, so the
// needs come from the title; tools/unit-coverage.js runs this over lib/units.json and ranks the missing drawers.
//
// drawer: an fbd kind Crux solves and draws, "mermaid" for flows, or null when only the visual tool or text art is
// left (that is where lessons come out without a proper figure).

export const NEEDS = [
  { need: 'shear force and bending moment diagrams', drawer: 'beam', re: /strength of materials|solid (and structural )?mechanics|mechanics of (solids|materials)|structur|stress analysis/i },
  { need: 'shaft torsion', drawer: 'shaft', re: /strength of materials|solid mechanics|mechanics of (solids|materials)|machine design|design of machine/i },
  { need: 'truss joints', drawer: 'joint', re: /structur|statics|engineering mechanics|applied mechanics/i },
  { need: 'friction and inclines', drawer: 'incline', re: /engineering mechanics|applied mechanics|statics|dynamics|kinetics|kinematics|mechanics i+\b|biomechanics/i },
  { need: 'pulleys and connected bodies', drawer: 'pulley', re: /engineering mechanics|applied mechanics|dynamics|kinetics|mechanics i+\b/i },
  { need: 'circuits', drawer: 'circuit', re: /electric|electronic|circuit|power transmission|microprocessor|avionics|biosensor/i },
  { need: 'phasors and power triangles', drawer: 'phasor', re: /electric(al)? (machines|power|technology|engineering)|power systems|power transmission|electrotechn|electromagnetic/i },
  { need: 'waveforms and signals', drawer: 'waveform', re: /communication|radio|telecom|signal|satellite|radar|electronic|teletraffic/i },
  { need: 'frequency response (Bode)', drawer: 'bode', re: /control|instrumentation|signals?|vibration/i },
  { need: 'block diagrams and flowcharts', drawer: 'mermaid', re: /control|programming|computer|software|systems engineering|management|production|manufactur/i },
  { need: 'velocity and acceleration diagrams of linkages', drawer: null, re: /mechanics of machines|theory of machines|mechanisms|kinematics/i },
  { need: 'gear trains and cam profiles', drawer: null, re: /mechanics of machines|theory of machines|mechanisms|machine design|design of machine/i },
  { need: 'x-y graphs from data or a formula (turning moment, response, performance curves)', drawer: null, re: /machines|vibration|dynamics|kinetics|aerodynamic|aeromechanics|flight|aircraft performance|propulsion|thermo|heat|fluid|hydraulic|hydrology|soil mechanics|material|control|measurement|metrology|statistic|numerical|mathematics|maths|calculus|transforms|complex analysis|physics|orbit|renewable|reliability|operations research|modeling|simulation|biomechanics/i },
  { need: 'root locus, Nyquist, pole-zero and step-response plots', drawer: null, re: /control|guidance|navigation|vibration|flight dynamics|mechatronic|automation|robotic/i },
  { need: "Mohr's circle and stress transformation", drawer: null, re: /strength of materials|solid mechanics|mechanics of (solids|materials)|stress analysis|elasticity|aerospace structures|aircraft structures/i },
  { need: 'thin-walled sections and shear flow', drawer: null, re: /aerospace structures|aircraft structures|thin.walled|structural analysis/i },
  { need: 'P-v and T-s cycle diagrams', drawer: null, re: /thermo|heat engines|power plant|refrigeration|ic engines|internal combustion|propulsion|gas turbine|energy conversion/i },
  { need: 'velocity triangles for turbomachines', drawer: null, re: /fluid mechanics|turbomachin|propulsion|hydraulic machines|fluid machines|gas turbine/i },
  { need: 'aerofoil and flight diagrams (lift, drag, V-n)', drawer: null, re: /aerodynamic|flight mechanics|aircraft performance|aircraft design|flight dynamics/i },
];

export function unitNeeds(title) {
  const t = String(title || '');
  const needs = NEEDS.filter((n) => n.re.test(t));
  return {
    covered: needs.filter((n) => n.drawer).map((n) => ({ need: n.need, drawer: n.drawer })),
    missing: needs.filter((n) => !n.drawer).map((n) => n.need),
  };
}

/** Over a list of { codes, title }: each unit's needs, and the missing drawers ranked by how many units want them. */
export function coverage(units) {
  const rows = units.map((u) => ({ code: (u.codes || [u.code]).filter(Boolean).join(' / '), title: u.title, ...unitNeeds(u.title) }));
  const gaps = {};
  for (const r of rows) for (const m of r.missing) (gaps[m] ||= []).push(r.code);
  const ranked = Object.entries(gaps).map(([need, codes]) => ({ need, units: codes.length, codes })).sort((a, b) => b.units - a.units);
  return { rows, ranked, unmatched: rows.filter((r) => !r.covered.length && !r.missing.length).map((r) => r.code) };
}
