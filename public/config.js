// Runtime configuration. Empty backendUrl = fully automatic backend discovery:
// the client probes its own origin, localhost dev ports, Render hostnames and
// the default Render backend. The static-site build overwrites this file using
// the BACKEND_URL environment variable (see scripts/build-frontend.js).
window.CONTRA_CONFIG = window.CONTRA_CONFIG || { backendUrl: '' };
