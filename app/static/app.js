/* All dashboard values are fetched from the FastAPI API; the browser computes no substitute metrics. */
const filter = document.querySelector('#service-filter');
const chart = document.querySelector('#latency-chart');
const legend = document.querySelector('#chart-legend');
const errorBox = document.querySelector('#app-error');
const numberFormat = new Intl.NumberFormat('en-US');
const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const colors = ['#5bd6a0','#62c3e7','#efbd69','#b69bff','#ef8ac1','#80d6ca','#ff927e','#a8b9ff'];

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try { detail = (await response.json()).detail || detail; } catch { /* Use status text when response isn't JSON. */ }
    throw new Error(detail);
  }
  return response.json();
}

function renderWarnings(warnings) {
  const list = document.querySelector('#quality-list');
  const badge = document.querySelector('#quality-count');
  const total = warnings.reduce((sum, item) => sum + item.count, 0);
  badge.textContent = total ? `${total} issue${total === 1 ? '' : 's'}` : 'All clear';
  badge.classList.toggle('has-issues', total > 0);
  if (!warnings.length) {
    list.innerHTML = '<li class="quality-empty">No data-quality issues in this selection.</li>';
    return;
  }
  list.innerHTML = warnings.map(item => `<li class="quality-item"><span class="warning-mark" aria-hidden="true">!</span><div><strong>${escapeHtml(warningTitle(item.type))} · ${item.count}</strong><p>${escapeHtml(item.message)}</p></div></li>`).join('');
}

function warningTitle(type) {
  return ({missing_latency:'Missing latency',negative_cost:'Invalid cost excluded',duplicate_records:'Duplicate records',service_name_variants:'Service name variants',invalid_values:'Invalid values'})[type] || 'Data warning';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

function renderMetrics(data) {
  const m = data.metrics;
  document.querySelector('#total-requests').textContent = numberFormat.format(m.total_requests);
  document.querySelector('#total-errors').textContent = numberFormat.format(m.total_errors);
  document.querySelector('#error-rate').textContent = m.error_rate == null ? '—' : `${(m.error_rate * 100).toFixed(2)}%`;
  document.querySelector('#reliability-status').textContent = m.error_rate == null ? 'NO DATA' : `${(m.error_rate * 100).toFixed(2)}% ERRORS`;
  document.querySelector('#reliability-status').classList.toggle('good', m.error_rate != null && m.error_rate < 0.01);
  document.querySelector('#total-cost').textContent = moneyFormat.format(m.valid_total_cost_usd);
  document.querySelector('#cost-per-1k').textContent = m.cost_per_1000_requests_usd == null ? '—' : moneyFormat.format(m.cost_per_1000_requests_usd);
  const valid = data.daily_p95.filter(point => Number.isFinite(point.p95_ms));
  const latestDate = valid.reduce((date, point) => point.date > date ? point.date : date, '');
  const latest = valid.filter(point => point.date === latestDate);
  document.querySelector('#latest-latency').textContent = latest.length ? `${numberFormat.format(Math.max(...latest.map(point => point.p95_ms)))} ms` : '—';
  document.querySelector('#latency-context').textContent = latest.length > 1 ? `Highest service P95 on ${latestDate}; see chart for each service.` : latest.length ? `Service P95 on ${latestDate}.` : 'No valid latency measurements.';
  document.querySelector('#date-range').textContent = data.date_range.start && data.date_range.end ? `${data.date_range.start} — ${data.date_range.end}` : 'No dates available';
  document.querySelector('#record-count').textContent = `${numberFormat.format(m.records)} source records in view`;
}

function renderChart(points) {
  const valid = points.filter(point => Number.isFinite(point.p95_ms));
  legend.replaceChildren();
  if (!valid.length) {
    chart.innerHTML = '<div class="loading">No valid P95 latency measurements for this selection.</div>';
    return;
  }
  const dates = [...new Set(points.map(point => point.date))].sort();
  const services = [...new Set(points.map(point => point.service))].sort();
  const maxValue = Math.max(...valid.map(point => point.p95_ms), 1);
  const yMax = Math.ceil(maxValue / 100) * 100;
  const width = 760, height = 250, left = 45, right = 12, top = 10, bottom = 29;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const x = index => left + (dates.length <= 1 ? plotWidth / 2 : index * plotWidth / (dates.length - 1));
  const y = value => top + plotHeight - (value / yMax) * plotHeight;
  let svg = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Daily P95 latency in milliseconds by service">`;
  for (let tick = 0; tick <= 4; tick++) {
    const value = yMax * tick / 4, py = y(value);
    svg += `<line class="chart-grid" x1="${left}" y1="${py}" x2="${width-right}" y2="${py}"/><text class="chart-axis" x="${left-8}" y="${py+3}" text-anchor="end">${numberFormat.format(value)}</text>`;
  }
  const dateIndices = [...new Set([0, Math.floor((dates.length - 1) / 4), Math.floor((dates.length - 1) / 2), Math.floor(3 * (dates.length - 1) / 4), dates.length - 1])];
  for (const index of dateIndices) svg += `<text class="chart-axis" x="${x(index)}" y="${height-5}" text-anchor="middle">${escapeHtml(dates[index].slice(5))}</text>`;
  services.forEach((service, serviceIndex) => {
    const color = colors[serviceIndex % colors.length];
    // Null values split the path, making missing measurements visible as a chart gap.
    const series = dates.map(date => points.find(point => point.date === date && point.service === service));
    let segment = [];
    const drawSegment = () => {
      if (segment.length > 1) svg += `<polyline class="chart-line" stroke="${color}" points="${segment.map(p => `${x(p.index)},${y(p.value)}`).join(' ')}"/>`;
      for (const p of segment) svg += `<circle class="chart-point" cx="${x(p.index)}" cy="${y(p.value)}" r="2.5" fill="${color}"><title>${escapeHtml(service)} · ${escapeHtml(dates[p.index])}: ${p.value} ms</title></circle>`;
      segment = [];
    };
    series.forEach((point, index) => {
      if (point && Number.isFinite(point.p95_ms)) segment.push({index, value: point.p95_ms});
      else drawSegment();
    });
    drawSegment();
    const item = document.createElement('span'); item.className = 'legend-item';
    item.innerHTML = `<span class="legend-swatch" style="background:${color}"></span>${escapeHtml(service)}`;
    legend.append(item);
  });
  svg += '</svg>';
  chart.innerHTML = svg;
}

async function updateDashboard() {
  errorBox.hidden = true;
  chart.innerHTML = '<div class="loading">Loading latency data…</div>';
  try {
    const data = await fetchJson(`/api/dashboard?service=${encodeURIComponent(filter.value)}`);
    renderMetrics(data);
    renderChart(data.daily_p95);
    renderWarnings(data.warnings);
  } catch (error) {
    chart.innerHTML = '<div class="loading">Dashboard data could not be loaded.</div>';
    showError(`Unable to load dashboard: ${error.message}`);
  }
}

async function start() {
  try {
    const {services} = await fetchJson('/api/services');
    for (const service of services) {
      const option = document.createElement('option'); option.value = service; option.textContent = service;
      filter.append(option);
    }
    filter.addEventListener('change', updateDashboard);
    await updateDashboard();
  } catch (error) {
    showError(`Unable to initialize dashboard: ${error.message}`);
    chart.innerHTML = '<div class="loading">Dashboard could not be initialized.</div>';
  }
}

start();
