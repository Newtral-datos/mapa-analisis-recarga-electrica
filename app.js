/* ══════════════════════════════════════════════════
   Distancia a un cargador por sección censal (Mapa Reve)
   ══════════════════════════════════════════════════ */

const SECCIONES_FILE = 'distancias_secciones.pmtiles';
const SOURCE_LAYER   = 'secciones';

const PUNTOS_FILE  = 'geodata_locations.pmtiles';
const PUNTOS_LAYER = 'secciones'; // nombre de capa heredado del tippecanoe original

const MUNICIPIOS_FILE  = 'municipios.pmtiles';
const MUNICIPIOS_LAYER = 'secciones'; // nombre de capa heredado del tippecanoe original
/* ── Estado inicial desde la URL (?vista=secciones&color=cargadores10k&puntos=1) para poder enlazar a una vista concreta ── */
const urlParams = new URLSearchParams(window.location.search);
let vistaPoligonos = urlParams.get('vista') === 'secciones' ? 'secciones' : 'municipios'; // 'secciones' | 'municipios'
let colorSeccion = urlParams.get('color') === 'cargadores10k' ? 'cargadores10k' : 'distancia'; // 'distancia' | 'cargadores10k' — solo aplica a la vista de secciones
let puntosVisibles = urlParams.get('puntos') === '1';

function capaPoligonoActual() {
  return vistaPoligonos === 'secciones' ? 'secciones-fill' : 'municipios-fill';
}

function colorSeccionActivo() {
  return colorSeccion === 'cargadores10k' ? cargadores10kColor : distanciaColor;
}

/* Refleja vistaPoligonos/colorSeccion en la URL sin añadir entradas al historial,
   para que la barra de direcciones se pueda copiar como enlace a la vista actual */
function syncUrl() {
  const params = new URLSearchParams();
  if (vistaPoligonos !== 'municipios') params.set('vista', vistaPoligonos);
  if (colorSeccion !== 'distancia') params.set('color', colorSeccion);
  if (puntosVisibles) params.set('puntos', '1');
  const query = params.toString();
  history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : ''));
}

function aplicarVista(vista) {
  vistaPoligonos = vista;
  document.querySelectorAll('[data-vista]').forEach(b => b.classList.toggle('active', b.dataset.vista === vista));

  const seccionesVisibles = vista === 'secciones';
  map.setLayoutProperty('secciones-fill', 'visibility', seccionesVisibles ? 'visible' : 'none');
  map.setLayoutProperty('secciones-line', 'visibility', seccionesVisibles ? 'visible' : 'none');
  map.setLayoutProperty('municipios-fill', 'visibility', seccionesVisibles ? 'none' : 'visible');
  map.setLayoutProperty('municipios-line', 'visibility', seccionesVisibles ? 'none' : 'visible');
  document.getElementById('color-toggle').classList.toggle('toggle-hidden', !seccionesVisibles);
}

function aplicarColor(color) {
  colorSeccion = color;
  document.querySelectorAll('[data-color]').forEach(b => b.classList.toggle('active', b.dataset.color === color));
  map.setPaintProperty('secciones-fill', 'fill-color', colorSeccionActivo());
}

function aplicarPuntos(visible) {
  puntosVisibles = visible;
  map.setLayoutProperty('puntos-circle', 'visibility', visible ? 'visible' : 'none');
  const togglePuntosBtn = document.getElementById('toggle-puntos-btn');
  togglePuntosBtn.classList.toggle('active', visible);
  togglePuntosBtn.setAttribute('aria-pressed', String(visible));
}

/* Extensión a encuadrar por defecto: península + Baleares + Canarias */
const SPAIN_BOUNDS = [[-18.5, 27.3], [4.6, 44.1]];
/* Margen extra para que la vista por defecto quede más alejada que el encuadre ajustado */
const ZOOM_OUT_EXTRA = 0;

/* ── Mapa ── */
const map = new maplibregl.Map({
  container: 'map',
  style: { version: 8, sources: {}, layers: [] },
  bounds: SPAIN_BOUNDS,
  fitBoundsOptions: { padding: 30 },
  minZoom: 3,
  maxBounds: [[-35, 12], [20, 60]],
  antialias: true,
});

/* Vista por defecto: la del encuadre, pero un nivel más lejos */
let defaultCenter = null;
let defaultZoom = null;

const infoPanel = document.getElementById('info-panel');
let popup = null;
let panelAnclado = false;

/* ── Paleta por deciles de dist_metros, centrada en #01f3b3 ──
   Cortes calculados sobre distancias_secciones.geojson (n=36.554, deciles 10-90%).
   El decil 5 (el que contiene la mediana, ~460-618 m) es el color base #01f3b3;
   por debajo se aclara hacia el blanco, por encima se oscurece. */
const DECILES = [169, 257, 351, 460.2, 618, 914, 1774, 4029, 8308.7];
const DECIL_COLORS = [
  '#002e22', '#00513c', '#007758', '#019d74', '#01cb96',
  '#01f3b3', '#39feca', '#7bfedc', '#aeffe9', '#d6fff4',
];

const distanciaColor = [
  'step', ['get', 'dist_metros'],
  DECIL_COLORS[0],
  DECILES[0], DECIL_COLORS[1],
  DECILES[1], DECIL_COLORS[2],
  DECILES[2], DECIL_COLORS[3],
  DECILES[3], DECIL_COLORS[4],
  DECILES[4], DECIL_COLORS[5],
  DECILES[5], DECIL_COLORS[6],
  DECILES[6], DECIL_COLORS[7],
  DECILES[7], DECIL_COLORS[8],
  DECILES[8], DECIL_COLORS[9],
];

function fmtDist(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m)} m`;
}

/* ── Paleta por cargadores/10.000 hab. (municipios, y secciones en modo "Cargadores/10k hab") ──
   Los polígonos sin ningún cargador se pintan en gris neutro. El resto se reparte en deciles
   (calculados sobre los 2.446 municipios con al menos un cargador — pendiente de recalcular
   sobre la distribución real de secciones cuando haya datos) sobre la misma rampa que la de
   distancia, pero de más claro (menos cargadores) a más oscuro (más cargadores) — orden
   inverso al de DECIL_COLORS. */
const CARGADORES10K_SIN_CARGADORES = '#d8d8d8';
const CARGADORES10K_SIN_DATOS = '#ffffff';
const CARGADORES10K_BREAKS = [3.46, 5.28, 7.13, 9.37, 12.19, 16.82, 24.59, 41.41, 88.76];
const CARGADORES10K_COLORS = [...DECIL_COLORS].reverse();

/* coalesce a 0: si la propiedad falta o es null, comparar/dividir directamente
   con ['get', ...] lanza un error de tipo en MapLibre y la expresión entera
   cae al color por defecto (negro) — de ahí el gris oscuro inesperado. */
const POBLACION = ['coalesce', ['get', 'poblacion'], 0];
const NUM_CARGADORES = ['coalesce', ['get', 'num_cargadores'], 0];
const CARGADORES_POR_10K = ['/', ['*', NUM_CARGADORES, 10000], POBLACION];

const cargadores10kColor = [
  'case',
  /* Polígonos sin población en el padrón (mancomunidades, comunidades de pastos, etc.) */
  ['<=', POBLACION, 0], CARGADORES10K_SIN_DATOS,
  ['==', CARGADORES_POR_10K, 0], CARGADORES10K_SIN_CARGADORES,
  [
    'step', CARGADORES_POR_10K,
    CARGADORES10K_COLORS[0],
    CARGADORES10K_BREAKS[0], CARGADORES10K_COLORS[1],
    CARGADORES10K_BREAKS[1], CARGADORES10K_COLORS[2],
    CARGADORES10K_BREAKS[2], CARGADORES10K_COLORS[3],
    CARGADORES10K_BREAKS[3], CARGADORES10K_COLORS[4],
    CARGADORES10K_BREAKS[4], CARGADORES10K_COLORS[5],
    CARGADORES10K_BREAKS[5], CARGADORES10K_COLORS[6],
    CARGADORES10K_BREAKS[6], CARGADORES10K_COLORS[7],
    CARGADORES10K_BREAKS[7], CARGADORES10K_COLORS[8],
    CARGADORES10K_BREAKS[8], CARGADORES10K_COLORS[9],
  ],
];

function fmtPerCapita(n) {
  return n.toFixed(1).replace('.', ',');
}

/* Separador de miles con punto, independiente del locale del navegador */
function fmtMiles(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/* CUSEC → últimos 5 dígitos como XX-XXX (ej. 0905904001 → 04-001) */
function fmtCusec(cusec) {
  if (!cusec) return '';
  const ultimos5 = String(cusec).slice(-5);
  return `${ultimos5.slice(0, 2)}-${ultimos5.slice(2)}`;
}

/* ── Leyenda: barra de color escalonada por deciles ── */
function renderLeyendaCargadores10k() {
  const limites = [0, ...CARGADORES10K_BREAKS, null];
  const segmentos = CARGADORES10K_COLORS.map((color, i) => {
    const rango = i === 0 ? `< ${fmtPerCapita(limites[1])}`
                : i === CARGADORES10K_COLORS.length - 1 ? `> ${fmtPerCapita(limites[i])}`
                : `${fmtPerCapita(limites[i])} – ${fmtPerCapita(limites[i + 1])}`;
    return `<span class="lp-seg" style="background:${color}" title="${rango}"></span>`;
  }).join('');

  document.getElementById('leyenda-panel').innerHTML = `
    <div class="lp-titulo">Cargadores por 10.000 hab.</div>
    <div class="lp-swatch-row">
      <span class="lp-swatch" style="background:${CARGADORES10K_SIN_CARGADORES}"></span>Sin cargadores
    </div>
    <div class="lp-bar">${segmentos}</div>
    <div class="lp-bar-labels">
      <span>0</span>
      <span>${fmtPerCapita(CARGADORES10K_BREAKS[4])}</span>
      <span>&gt; ${fmtPerCapita(CARGADORES10K_BREAKS[8])}</span>
    </div>`;
}

function renderLeyendaDistancia() {
  const limites = [0, ...DECILES, null];
  const segmentos = DECIL_COLORS.map((color, i) => {
    const rango = i === 0 ? `< ${fmtDist(limites[1])}`
                : i === DECIL_COLORS.length - 1 ? `> ${fmtDist(limites[i])}`
                : `${fmtDist(limites[i])} – ${fmtDist(limites[i + 1])}`;
    return `<span class="lp-seg" style="background:${color}" title="${rango}"></span>`;
  }).join('');

  document.getElementById('leyenda-panel').innerHTML = `
    <div class="lp-titulo">Distancia al cargador más cercano</div>
    <div class="lp-bar">${segmentos}</div>
    <div class="lp-bar-labels">
      <span>0 m</span>
      <span>${fmtDist(DECILES[4])}</span>
      <span>&gt; ${fmtDist(DECILES[8])}</span>
    </div>`;
}

function renderLeyenda() {
  if (vistaPoligonos === 'municipios' || colorSeccion === 'cargadores10k') {
    renderLeyendaCargadores10k();
  } else {
    renderLeyendaDistancia();
  }
  if (puntosVisibles) {
    document.getElementById('leyenda-panel').insertAdjacentHTML('beforeend',
      `<div class="lp-sep"></div><div class="lp-desc"><strong>Un punto puede tener más de un cargador</strong></div>`);
  }
}

/* ── Carga ── */
map.on('load', async () => { try {

  /* Alejar la vista inicial respecto al encuadre ajustado a SPAIN_BOUNDS */
  defaultCenter = map.getCenter();
  defaultZoom = map.getZoom() - ZOOM_OUT_EXTRA;
  map.jumpTo({ center: defaultCenter, zoom: defaultZoom });

  const protocol = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile.bind(protocol));

  /* Mapa base CARTO light */
  map.addSource('basemap', {
    type: 'raster',
    tiles: ['https://cartodb-basemaps-a.global.ssl.fastly.net/light_all/{z}/{x}/{y}{r}.png'],
    tileSize: 256,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>',
  });
  map.addLayer({ id: 'basemap', type: 'raster', source: 'basemap' });

  /* Fuente PMTiles */
  map.addSource('secciones', { type: 'vector', url: `pmtiles://${SECCIONES_FILE}` });

  /* Relleno de secciones, oculto hasta que se activa la vista */
  map.addLayer({
    id: 'secciones-fill',
    type: 'fill',
    source: 'secciones',
    'source-layer': SOURCE_LAYER,
    layout: { visibility: 'none' },
    paint: {
      'fill-color': colorSeccionActivo(),
      'fill-opacity': 0.7,
    },
  });

  /* Contorno de secciones */
  map.addLayer({
    id: 'secciones-line',
    type: 'line',
    source: 'secciones',
    'source-layer': SOURCE_LAYER,
    layout: { visibility: 'none' },
    paint: {
      'line-color': '#494949',
      'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.2, 10, 0.6],
      'line-opacity': 0.4,
    },
  });

  /* Fuente PMTiles de municipios */
  map.addSource('municipios', { type: 'vector', url: `pmtiles://${MUNICIPIOS_FILE}` });

  /* Relleno de municipios — vista por defecto */
  map.addLayer({
    id: 'municipios-fill',
    type: 'fill',
    source: 'municipios',
    'source-layer': MUNICIPIOS_LAYER,
    paint: {
      'fill-color': cargadores10kColor,
      'fill-opacity': 0.7,
    },
  });

  /* Contorno de municipios */
  map.addLayer({
    id: 'municipios-line',
    type: 'line',
    source: 'municipios',
    'source-layer': MUNICIPIOS_LAYER,
    paint: {
      'line-color': '#494949',
      'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.2, 10, 0.6],
      'line-opacity': 0.4,
    },
  });

  /* Fuente y capa de puntos de recarga, oculta hasta que se activa el botón */
  map.addSource('puntos', { type: 'vector', url: `pmtiles://${PUNTOS_FILE}` });
  map.addLayer({
    id: 'puntos-circle',
    type: 'circle',
    source: 'puntos',
    'source-layer': PUNTOS_LAYER,
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2.2, 5, 2.6, 8, 4, 12, 6.5, 16, 10],
      'circle-color': '#eaea40',
      'circle-opacity': 0.9,
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 8, 0.8, 14, 1.5],
      'circle-stroke-color': '#494949',
      'circle-stroke-opacity': 0.85,
    },
  });

  /* Aplicar el estado inicial leído de la URL (visibilidad de capas, paint y clases activas de los botones) */
  aplicarVista(vistaPoligonos);
  aplicarColor(colorSeccion);
  aplicarPuntos(puntosVisibles);

  /* Controles */
  map.addControl(new GeocoderControl(), 'top-right');
  map.addControl(new maplibregl.NavigationControl(), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

  /* ── Panel info (hover) — prioriza puntos sobre polígonos; no se actualiza si está anclado ── */
  map.on('mousemove', e => {
    const poligonoCapa = capaPoligonoActual();
    const capas = puntosVisibles ? ['puntos-circle', poligonoCapa] : [poligonoCapa];
    const feats = map.queryRenderedFeatures(e.point, { layers: capas });
    map.getCanvas().style.cursor = feats.length ? 'pointer' : '';
    if (panelAnclado) return;
    if (!feats.length) {
      infoPanel.classList.add('ip-hidden');
      return;
    }
    const feat = feats[0];
    if (feat.layer.id === 'puntos-circle') renderPanelPunto(feat.properties);
    else if (vistaPoligonos === 'secciones') renderPanelSeccion(feat.properties);
    else renderPanelMunicipio(feat.properties);
    infoPanel.classList.remove('ip-hidden');
  });

  /* ── Click: los puntos abren popup; los polígonos anclan el panel de info ── */
  map.on('click', e => {
    const poligonoCapa = capaPoligonoActual();
    const capas = puntosVisibles ? ['puntos-circle', poligonoCapa] : [poligonoCapa];
    const feats = map.queryRenderedFeatures(e.point, { layers: capas });
    if (!feats.length) {
      panelAnclado = false;
      infoPanel.classList.remove('ip-anclado');
      return;
    }
    const feat = feats[0];
    if (feat.layer.id === 'puntos-circle') {
      renderPopupPunto(e.lngLat, feat.properties);
      return;
    }
    panelAnclado = true;
    if (vistaPoligonos === 'secciones') renderPanelSeccion(feat.properties, true);
    else renderPanelMunicipio(feat.properties, true);
    infoPanel.classList.remove('ip-hidden');
    infoPanel.classList.add('ip-anclado');
  });

  /* ── Reset ── */
  document.getElementById('reset-btn').addEventListener('click', () =>
    map.easeTo({ center: defaultCenter, zoom: defaultZoom, duration: 1200 })
  );

  /* ── Toggle puntos de recarga ── */
  document.getElementById('toggle-puntos-btn').addEventListener('click', () => {
    aplicarPuntos(!puntosVisibles);
    renderLeyenda();
    syncUrl();
  });

  /* ── Toggle vista de polígonos (secciones / municipios) ── */
  document.querySelectorAll('[data-vista]').forEach(btn => {
    btn.addEventListener('click', () => {
      aplicarVista(btn.dataset.vista);

      panelAnclado = false;
      infoPanel.classList.add('ip-hidden');
      infoPanel.classList.remove('ip-anclado');
      renderLeyenda();
      syncUrl();
    });
  });

  /* ── Toggle de color dentro de la vista de secciones (distancia / cargadores·10k hab) ── */
  document.querySelectorAll('[data-color]').forEach(btn => {
    btn.addEventListener('click', () => {
      aplicarColor(btn.dataset.color);
      renderLeyenda();
      if (panelAnclado && vistaPoligonos === 'secciones' && lastSeccionProps) {
        renderPanelSeccion(lastSeccionProps, true);
      }
      syncUrl();
    });
  });

  renderLeyenda();

} catch (err) {
  console.error('Error inicializando el mapa:', err);
}});

/* ── Panel de info (hover, o anclado tras un click en un polígono) ── */
let lastSeccionProps = null;
function renderPanelSeccion(p, anclado = false) {
  lastSeccionProps = p;
  const municipio = p.NMUN || '—';
  const dir       = [p.provincia, p.ccaa].filter(Boolean).join(', ');
  const dist      = p.dist_metros != null ? `${fmtMiles(p.dist_metros)} m` : '—';
  const pob       = p.poblacion != null ? fmtMiles(p.poblacion) : '—';
  const numCargadores = p.num_cargadores != null ? fmtMiles(p.num_cargadores) : '—';
  const cargadores10k = (p.num_cargadores != null && p.poblacion > 0)
    ? fmtPerCapita((p.num_cargadores * 10000) / p.poblacion)
    : '—';

  infoPanel.innerHTML = `
    <div class="ip-bar"></div>
    <div class="ip-body">
      ${anclado ? `<button type="button" class="ip-close" id="ip-close-btn" aria-label="Quitar fijado">&times;</button>` : ''}
      <div class="ip-header">
        <span class="ip-tag">${escHtml(fmtCusec(p.CUSEC))}</span>
      </div>
      <div class="ip-name">${escHtml(municipio)}</div>
      ${dir ? `<div class="ip-sub">${escHtml(dir)}</div>` : ''}
      <div class="ip-sep"></div>
      <div class="ip-stats">
        <div class="ip-stat">
          <span class="ip-stat-val">${dist}</span>
          <span class="ip-stat-key">Dist. cargador</span>
        </div>
        <div class="ip-stat">
          <span class="ip-stat-val">${numCargadores}</span>
          <span class="ip-stat-key">Cargadores</span>
        </div>
        ${colorSeccion === 'cargadores10k' ? `
        <div class="ip-stat ip-stat--wide">
          <span class="ip-stat-val">${cargadores10k}</span>
          <span class="ip-stat-key">Cargadores / 10.000 hab.</span>
        </div>` : ''}
        <div class="ip-stat ip-stat--wide">
          <span class="ip-stat-val">${pob}</span>
          <span class="ip-stat-key">Población</span>
        </div>
      </div>
    </div>`;

  attachCierrePanel(anclado);
}

/* ── Panel de info de un municipio (hover, o anclado tras un click) ── */
function renderPanelMunicipio(p, anclado = false) {
  const municipio     = p.municipio || '—';
  const dir           = [p.provincia, p.ccaa].filter(Boolean).join(', ');
  const numCargadores = p.num_cargadores != null ? fmtMiles(p.num_cargadores) : '—';
  const pob           = p.poblacion != null ? fmtMiles(p.poblacion) : '—';

  infoPanel.innerHTML = `
    <div class="ip-bar"></div>
    <div class="ip-body">
      ${anclado ? `<button type="button" class="ip-close" id="ip-close-btn" aria-label="Quitar fijado">&times;</button>` : ''}
      <div class="ip-name">${escHtml(municipio)}</div>
      ${dir ? `<div class="ip-sub">${escHtml(dir)}</div>` : ''}
      <div class="ip-sep"></div>
      <div class="ip-stats">
        <div class="ip-stat">
          <span class="ip-stat-val">${numCargadores}</span>
          <span class="ip-stat-key">Cargadores</span>
        </div>
        <div class="ip-stat">
          <span class="ip-stat-val">${pob}</span>
          <span class="ip-stat-key">Población</span>
        </div>
      </div>
    </div>`;

  attachCierrePanel(anclado);
}

/* ── Cierre del panel anclado (botón ×) ── */
function attachCierrePanel(anclado) {
  if (!anclado) return;
  document.getElementById('ip-close-btn').addEventListener('click', () => {
    panelAnclado = false;
    infoPanel.classList.add('ip-hidden');
    infoPanel.classList.remove('ip-anclado');
  });
}

/* ── Panel de info de un punto de recarga (hover) ── */
function renderPanelPunto(p) {
  const nombre   = p.nombre || p.cpo_name || '—';
  const dir      = [p.direccion, p.municipio].filter(Boolean).join(', ');
  const potencia = p.potencia_max_kw != null ? `${p.potencia_max_kw} kW` : '—';

  infoPanel.innerHTML = `
    <div class="ip-bar"></div>
    <div class="ip-body">
      <div class="ip-header">
        <span class="ip-tag">${escHtml(p.cpo_name || '')}</span>
      </div>
      <div class="ip-name">${escHtml(nombre)}</div>
      ${dir ? `<div class="ip-sub">${escHtml(dir)}</div>` : ''}
      <div class="ip-sep"></div>
      <div class="ip-stats">
        <div class="ip-stat">
          <span class="ip-stat-val">${potencia}</span>
          <span class="ip-stat-key">Pot. máx.</span>
        </div>
      </div>
    </div>`;
}

/* ── Popup de un punto de recarga (click) ── */
function renderPopupPunto(lngLat, p) {
  const nombre   = p.nombre || p.cpo_name || '—';
  const dir      = p.direccion || '';
  const loc      = [p.municipio, p.codigo_postal].filter(Boolean).join(' ');
  const potencia = p.potencia_max_kw != null ? `${p.potencia_max_kw} kW` : '—';
  const tipoCte  = p.tipo_cte || '';

  const stat = (k, v) => v ? `<div class="pp-stat"><span class="pp-stat-key">${k}</span><span class="pp-stat-val">${escHtml(String(v))}</span></div>` : '';

  const html = `
    <div>
      <div class="pp-bar"></div>
      <div class="pp-inner">
        <div class="pp-header">
          <span class="pp-badge">${escHtml(p.cpo_name || 'Operador desconocido')}</span>
        </div>
        <p class="pp-nombre">${escHtml(nombre)}</p>
        ${dir || loc ? `
          <div class="pp-sep"></div>
          <div class="pp-addr">
            ${dir ? `<span class="pp-addr-line pp-addr-line--street">${escHtml(dir)}</span>` : ''}
            ${loc ? `<span class="pp-addr-line">${escHtml(loc)}</span>` : ''}
          </div>` : ''}
        <div class="pp-sep"></div>
        <div class="pp-stats">
          ${stat('Potencia', potencia)}
          ${stat('Tipo', tipoCte)}
        </div>
      </div>
    </div>`;

  if (!popup) popup = new maplibregl.Popup({ closeButton: true, closeOnClick: false, offset: 14, maxWidth: '280px' });
  popup.setLngLat(lngLat).setHTML(html).addTo(map);
}

/* ── Utilidades ── */
function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ══════════════════════════════════════════
   Geocoder (Nominatim)
   ══════════════════════════════════════════ */
class GeocoderControl {
  onAdd(map) {
    this._map = map;
    this._container = document.createElement('div');
    this._container.className = 'maplibregl-ctrl geocoder-ctrl';
    this._input = document.createElement('input');
    this._input.type = 'text';
    this._input.placeholder = 'Buscar lugar…';
    this._input.className = 'geocoder-input';
    this._input.setAttribute('autocomplete', 'off');
    this._list = document.createElement('div');
    this._list.className = 'geocoder-results';
    this._list.hidden = true;
    this._container.appendChild(this._input);
    this._container.appendChild(this._list);

    let timer;
    this._input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = this._input.value.trim();
      if (q.length < 3) { this._list.innerHTML = ''; this._list.hidden = true; return; }
      timer = setTimeout(() => this._search(q), 350);
    });
    this._input.addEventListener('keydown', e => { if (e.key === 'Escape') this._list.hidden = true; });
    document.addEventListener('click', e => { if (!this._container.contains(e.target)) this._list.hidden = true; });
    return this._container;
  }

  async _search(q) {
    try {
      const data = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=5&accept-language=es&countrycodes=es`
      ).then(r => r.json());
      this._render(data);
    } catch { /* sin red */ }
  }

  _render(items) {
    this._list.innerHTML = '';
    if (!items.length) {
      const el = document.createElement('div');
      el.className = 'geocoder-item geocoder-empty';
      el.textContent = 'Sin resultados';
      this._list.appendChild(el);
    } else {
      items.forEach(item => {
        const el = document.createElement('div');
        el.className = 'geocoder-item';
        el.textContent = item.display_name;
        el.addEventListener('click', () => {
          this._input.value = item.display_name;
          this._list.hidden = true;
          const bb = item.boundingbox;
          if (bb) {
            this._map.fitBounds(
              [[parseFloat(bb[2]), parseFloat(bb[0])], [parseFloat(bb[3]), parseFloat(bb[1])]],
              { padding: 60, maxZoom: 14 }
            );
          } else {
            this._map.flyTo({ center: [parseFloat(item.lon), parseFloat(item.lat)], zoom: 13 });
          }
        });
        this._list.appendChild(el);
      });
    }
    this._list.hidden = false;
  }

  onRemove() { this._container.parentNode?.removeChild(this._container); }
}
