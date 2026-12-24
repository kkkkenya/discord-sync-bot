// The values in a plain-text question that Rich.jsx puts in bold: "6 m", "E = 200 GPa", "I = 80 x 10^6 mm^4".
const UNITS = 'kN/m|mm|cm|km|m|kN·m|kNm|N·m|Nm|N/mm²|N/mm2|N/m²|N/m|MN|kN|N|GPa|MPa|kPa|Pa|rad/s|rpm|rev/min|kg|g|ms|s|min|h|kW|MW|W|kJ|J|°C|K|%|°|Hz|kHz|V|A|Ω';
const UNIT = `(?:(?:mm|cm|m)(?:\\^?[2-4]|[²³⁴])|${UNITS})(?![\\w^²³⁴])`;
const POWER = '(?:\\s*[x×]\\s*10(?:\\^?-?\\d+|[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+))?';
export const VALUE = new RegExp(`(\\b[A-Za-zα-ωΑ-Ω][\\w']{0,3}\\s*=\\s*-?\\d[\\d,/]*(?:\\.\\d+)?${POWER}(?:\\s*${UNIT})?|-?\\b\\d+(?:[.,]\\d+)?${POWER}\\s?${UNIT})`, 'g');
