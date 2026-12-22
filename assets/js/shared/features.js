/*
 * UI feature switches (window.HL_CONFIG.features, written by config.js / the site build). Public, never secrets.
 *
 * classMode — the class ("핸즈온") screens: portal topics + class entry, /join/, class/solo labs (lab/?lab= · lab/?class=) and the
 * instructor class mode. Default false = hidden; the code and the live class data are untouched, flipping it back on restores everything.
 */
export const classModeOn = () => window.HL_CONFIG?.features?.classMode === true;
