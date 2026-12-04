import { getComparisonPeriods, getPeriods } from './periods.js';
import { orderDateFilter } from './superset.js';
import { fillSelectFilters } from './select-filters.js';

const mainPeriods = document.querySelector('#periods');
const crossDashboard = document.querySelector('#cross-dashboard');
const periodInstructions = document.querySelector('#period-instructions');
const comparison = document.querySelector('#comparison');
const comparisonPeriods = document.querySelector('#comparison-periods');
const comparisonSource = document.querySelector('#comparison-source');
const grain = document.querySelector('#comparison-grain');
const setGrain = document.querySelector('#set-comparison-grain');
const status = document.querySelector('#status');
const helpButton = document.querySelector('#help-button');
const helpPanel = document.querySelector('#help-panel');
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'UTC',
});
const displayDate = iso => dateFormat.format(new Date(iso));
const comparisonTitles = ['Предыдущая неделя', 'Предыдущий период', 'Предыдущий месяц'];
let busy = false;
let comparisonReady = false;
let comparisonRequest = 0;

for (const list of [mainPeriods, comparisonPeriods]) {
  for (const [index, period] of getPeriods().entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    const title = document.createElement('strong');
    title.textContent = list === comparisonPeriods ? comparisonTitles[index] : period.title;
    const dates = document.createElement('span');
    dates.className = 'dates';
    button.append(title, dates);
    button.addEventListener('click', () => run(button, async tabId => {
      if (list === mainPeriods) {
        const periods = getPeriods();
        renderPeriods(mainPeriods, periods);
        const { start, end, lastDay } = periods[index];
        if (!crossDashboard.checked) {
          return execute(tabId, fillSelectFilters, [{ start, end: lastDay, dashboardPeriod: true }]);
        }
        const result = await execute(tabId, orderDateFilter, [{ start, end }]);
        if (result.ok && comparison.open) await refreshComparison(tabId);
        return result;
      }

      const { source, periods } = await refreshComparison(tabId);
      if (!source.ok) return source;
      const { start, end } = periods[index];
      return execute(tabId, fillSelectFilters, [{ start, end }]);
    }));
    list.append(button);
  }
}

function renderPeriods(list, periods) {
  for (const [index, dates] of [...list.querySelectorAll('.dates')].entries()) {
    const period = periods[index];
    dates.textContent = period ? `${displayDate(period.start)} — ${displayDate(period.lastDay)}` : '';
  }
}

function updateControls() {
  crossDashboard.disabled = busy;
  for (const button of mainPeriods.querySelectorAll('button')) button.disabled = busy;
  for (const button of comparisonPeriods.querySelectorAll('button')) button.disabled = busy || !comparisonReady;
  grain.disabled = busy;
  setGrain.disabled = busy || !grain.value;
}

async function activeTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab.id;
}

async function execute(tabId, func, args = []) {
  const [injection] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return injection.result;
}

async function refreshComparison(tabId) {
  const request = ++comparisonRequest;
  let source;
  try {
    source = await execute(tabId ?? await activeTabId(), orderDateFilter);
  } catch {
    source = { ok: false, message: 'Откройте дашборд Superset, чтобы выбрать период сравнения.' };
  }
  const periods = source.ok ? getComparisonPeriods(source) : [];
  if (request === comparisonRequest) {
    comparisonReady = source.ok;
    renderPeriods(comparisonPeriods, periods);
    const lastDay = source.ok && new Date(new Date(source.end).getTime() - 86_400_000);
    comparisonSource.textContent = source.ok
      ? `Дата создания заказа · ${displayDate(source.start)} — ${dateFormat.format(lastDay)}`
      : source.message;
    updateControls();
  }
  return { source, periods };
}

function updateMode() {
  comparison.hidden = !crossDashboard.checked;
  if (comparison.hidden) comparison.open = false;
  periodInstructions.textContent = crossDashboard.checked
    ? 'Выберите период для поля «Дата создания заказа».'
    : 'Откройте панель фильтров и выберите период для полей «От» и «До» или «Дата запроса».';
  status.textContent = '';
  status.removeAttribute('data-error');
  updateControls();
}

renderPeriods(mainPeriods, getPeriods());
crossDashboard.checked = localStorage.getItem('cross-dashboard') !== 'off';
crossDashboard.addEventListener('change', () => {
  localStorage.setItem('cross-dashboard', crossDashboard.checked ? 'on' : 'off');
  updateMode();
});
updateMode();
comparison.addEventListener('toggle', () => {
  if (!comparison.open || comparison.hidden) return;
  comparisonReady = false;
  renderPeriods(comparisonPeriods, []);
  comparisonSource.textContent = 'Читаем «Дату создания заказа»…';
  updateControls();
  refreshComparison();
});
grain.addEventListener('change', updateControls);
setGrain.addEventListener('click', () => run(setGrain,
  tabId => execute(tabId, fillSelectFilters, [{ grain: grain.value }])));

function setHelpOpen(open) {
  helpPanel.hidden = !open;
  helpButton.setAttribute('aria-expanded', String(open));
}

helpButton.addEventListener('click', () => setHelpOpen(helpPanel.hidden));
document.addEventListener('click', event => {
  if (!helpPanel.hidden && !helpButton.parentElement.contains(event.target)) setHelpOpen(false);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || helpPanel.hidden) return;
  event.preventDefault();
  setHelpOpen(false);
  helpButton.focus();
});

async function run(trigger, action) {
  busy = true;
  updateControls();
  status.removeAttribute('data-error');
  status.textContent = 'Заполняем поля…';
  try {
    const result = await action(await activeTabId());
    status.toggleAttribute('data-error', !result.ok);
    status.textContent = result.message;
  } catch {
    status.setAttribute('data-error', '');
    status.textContent = 'Не удалось заполнить поля на этой вкладке. Откройте дашборд Superset и повторите.';
  } finally {
    busy = false;
    updateControls();
    trigger.focus();
  }
}
