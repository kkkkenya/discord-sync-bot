// Which diagrams each unit needs, and which of them Crux can draw (owner, 2026-12-10: the checks must work for every
// unit, 5th year included: aerospace structures, dynamics, ...). Pure. The hub's unit list has titles only, so the
// needs come from the title; tools/unit-coverage.js runs this over lib/units.json and ranks the missing drawers.
//
// Each need lists the fbd kinds (built or planned) that serve it, plus "mermaid" for flow/plan diagrams (always built).
// Whether a need is covered depends on the built kind list passed in, so the table stays accurate as kinds are added.

export const NEEDS = [
  { need: 'shear force and bending moment diagrams', kinds: ['beam'], re: /strength of materials|solid (and structural )?mechanics|mechanics of (solids|materials)|structur|stress analysis/i },
  { need: 'beam deflection and elastic curves', kinds: ['beam'], re: /strength of materials|theory of structures|solid (and structural )?mechanics|mechanics of (solids|materials)/i },
  { need: 'shaft torsion', kinds: ['shaft'], re: /strength of materials|solid (and structural )?mechanics|mechanics of (solids|materials)|machine design|design of machine/i },
  { need: 'truss joints', kinds: ['joint', 'truss'], re: /structur|statics|engineering mechanics|applied mechanics/i },
  { need: 'indeterminate beams, frames and trusses', kinds: ['frame', 'truss'], re: /theory of structures|structural analysis/i },
  { need: 'influence lines and moving loads', kinds: ['influence'], re: /theory of structures|structural analysis/i },
  { need: 'friction and inclines', kinds: ['incline'], re: /engineering mechanics|applied mechanics|statics|(?<!fluid |gas |flight )\bdynamics\b|kinetics|kinematics|^mechanics i+\b|biomechanics/i },
  { need: 'pulleys and connected bodies', kinds: ['pulley'], re: /engineering mechanics|applied mechanics|(?<!fluid |gas |flight )\bdynamics\b|kinetics|^mechanics i+\b/i },
  { need: 'circuits', kinds: ['circuit'], re: /electric|electronic|circuit|power transmission|microprocessor|avionics|biosensor/i },
  { need: 'mesh/nodal circuits, Thevenin, transients and op-amps', kinds: ['netlist'], re: /circuit theory|electronics|electrical machines/i },
  { need: 'phasors and power triangles', kinds: ['phasor', 'power'], re: /electric(al)? (machines|power|technology|engineering)|power systems|power transmission|electrotechn|electromagnetic/i },
  { need: 'three-phase systems', kinds: ['threephase'], re: /electrical machines|power systems|utilization of electrical energy|power transmission/i },
  { need: 'one-line diagrams and faults', kinds: ['powersys'], re: /power systems|power transmission and distribution/i },
  { need: 'waveforms and signals', kinds: ['waveform'], re: /communication (systems?|engineering)|(mobile|wireless|satellite|radio|digital|data) communication|radio|telecom|signal|satellite|radar|electronic|teletraffic/i },
  { need: 'frequency response (Bode)', kinds: ['bode'], re: /(?<!quality )\bcontrol\b|instrumentation|signals?|vibration/i },
  { need: 'logic gates, K-maps, flip-flops and timing', kinds: ['logic'], re: /digital electronics|microprocessor|programmable logic|computer (systems? )?(organi[sz]ation|architecture)/i },
  { need: 'ladder logic', kinds: ['ladder'], re: /programmable logic controllers|\bplc\b/i },
  { need: 'field lines and potentials', kinds: ['field'], re: /electromagnetic fields/i },
  { need: 'block diagrams and flowcharts', kinds: ['mermaid'], re: /(?<!quality )\bcontrol\b|programming|computer(?! aided)|computing|software|systems engineering|management|production|manufactur|public health|environmental engineering/i },
  { need: 'project plans and CPM/Gantt', kinds: ['mermaid'], re: /construction management|\bproject\b/i },
  { need: 'velocity and acceleration diagrams of linkages', kinds: ['mechanism'], re: /mechanics of machines|theory of machines|mechanisms|kinematics|farm power|machinery/i },
  { need: 'gear trains and cam profiles', kinds: ['gears', 'cam'], re: /mechanics of machines|theory of machines|mechanisms|machine design|design of machine|farm power|machinery/i },
  { need: 'x-y graphs from data or a formula (turning moment, response, performance curves)', kinds: ['graph'], re: /machines|vibration|dynamics|kinetics|aerodynamic|aeromechanics|flight|aircraft performance|propulsion|thermo|heat|fluid|hydraulic|hydrology|irrigation|water resources|traffic|soil mechanics|material|(?<!quality )\bcontrol\b|quality control|measurement|metrology|statistic|numerical|mathematics|maths|calculus|transforms|complex analysis|physics|orbit|renewable|energy|reliability|operations research|modeling|simulation|biomechanics|circuit theory|(analogue|physical|power) electronics|signals and systems|farm power|machinery/i },
  { need: 'root locus, Nyquist, pole-zero and step-response plots', kinds: ['control'], re: /(?<!quality )\bcontrol\b|signals and systems|guidance|navigation|vibration|flight dynamics|mechatronic|automation|robotic/i },
  { need: "Mohr's circle and stress transformation", kinds: ['mohr'], re: /strength of materials|solid (and structural )?mechanics|mechanics of (solids|materials)|stress analysis|elasticity|aerospace structures|aircraft structures?|soil mechanics|geotechnical/i },
  { need: 'thin-walled sections and shear flow', kinds: ['thinwall'], re: /aerospace structures|aircraft structures?|thin.walled|structural analysis/i },
  { need: 'P-v and T-s cycle diagrams', kinds: ['cycle'], re: /thermo|heat engines|power plant|refrigeration|ic engines|internal combustion|propulsion|gas turbine|energy conversion/i },
  { need: 'velocity triangles for turbomachines', kinds: ['triangle'], re: /fluid mechanics|turbomachin|propulsion|hydraulic machines|fluid machines|gas turbine/i },
  { need: 'aerofoil and flight diagrams (lift, drag, V-n)', kinds: ['flight'], re: /aerodynamic|aeromechanics|flight mechanics|aircraft performance|aircraft design|flight dynamics/i },
  { need: 'surveying traverses, levelling and curves', kinds: ['survey'], re: /surveying|highway engineering|photogrammetry|land use/i },
  { need: 'open channels and specific energy', kinds: ['channel'], re: /hydraulics|irrigation|water resources|hydrology|fluid mechanics/i },
  { need: 'soil tests, earth pressure and bearing capacity', kinds: ['soil'], re: /soil mechanics|foundation engineering|geotechnical|highway materials/i },
  { need: 'reinforced concrete and section design', kinds: ['rcsection', 'section'], re: /structural design/i },
  { need: 'vectors and force resolution', kinds: ['vector'], re: /\bvectors?\b|vector analysis|statics/i },
  { need: 'vibration and modes', kinds: ['vibration'], re: /vibration|mechanics of machines|(?<!fluid |gas )\bdynamics\b/i },
  { need: 'rotating and reciprocating balancing', kinds: ['balance'], re: /mechanics of machines|theory of machines/i },
  { need: 'orbits and trajectories', kinds: ['orbit'], re: /\borbit|\bspace(?! maintenance)/i },
  { need: 'psychrometric charts and air conditioning', kinds: ['psychro'], re: /crop processing|drying|air conditioning|refrigeration|agricultural process/i },
];

export function unitNeeds(title, built = []) {
  const t = String(title || '');
  const has = new Set(built);
  const needs = NEEDS.filter((n) => n.re.test(t)).map((n) => ({
    need: n.need,
    kinds: [...n.kinds],
    built: n.kinds.some((k) => k === 'mermaid' || has.has(k)),
  }));
  return {
    needs,
    covered: needs.filter((n) => n.built).map(({ need, kinds }) => ({ need, kinds })),
    missing: needs.filter((n) => !n.built).map((n) => n.need),
  };
}

/** Over a list of { codes, title }: each unit's needs, missing drawers ranked by demand, and per-department summary. */
export function coverage(units, built = []) {
  const rows = units.map((u) => ({
    code: (u.codes || [u.code]).filter(Boolean).join(' / '),
    title: u.title,
    ...unitNeeds(u.title, built),
  }));
  const gaps = {};
  const byDept = {};
  for (const r of rows) {
    const dept = (r.code.match(/^[A-Za-z]+/)?.[0] || 'OTHER').toUpperCase();
    const d = (byDept[dept] ||= { units: 0, matched: 0, unmatched: [], missing: {} });
    d.units += 1;
    if (r.needs.length) d.matched += 1;
    else d.unmatched.push(r.code);
    for (const m of r.missing) {
      (gaps[m] ||= []).push(r.code);
      d.missing[m] = (d.missing[m] || 0) + 1;
    }
  }
  const ranked = Object.entries(gaps)
    .map(([need, codes]) => ({ need, units: codes.length, codes }))
    .sort((a, b) => b.units - a.units);
  return {
    rows,
    ranked,
    unmatched: rows.filter((r) => !r.needs.length).map((r) => r.code),
    byDept,
  };
}
