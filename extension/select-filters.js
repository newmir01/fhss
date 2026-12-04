// Runs in the dashboard tab through chrome.scripting.executeScript.
export async function fillSelectFilters({ start, end, grain, dashboardPeriod = false }) {
  const datePairs = dashboardPeriod
    ? [
      { start: 'От', end: 'До' },
      { start: 'Дата запроса (от)', end: 'Дата запроса (до)' },
    ]
    : [{ start: 'Период для сравнения (от)', end: 'Период для сравнения (до)' }];
  const grainLabels = {
    day: ['День', 'Day', '1 день', 'P1D'],
    week: ['Неделя', 'Week', '1 неделя', 'P1W'],
    month: ['Месяц', 'Month', '1 месяц', 'P1M'],
    year: ['Год', 'Year', '1 год', 'P1Y'],
    hour: ['Час', 'Hour', '1 час', 'PT1H'],
  };
  const normalize = text => (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const formControls = 'input[role="combobox"]';
  const failure = message => ({ ok: false, message });

  function isVisible(node) {
    return node && node.getClientRects().length > 0
      && getComputedStyle(node).visibility === 'visible'
      && !node.closest('[hidden], [aria-hidden="true"]');
  }

  function findFilter(name) {
    const labels = [...document.querySelectorAll(
      '[data-test="filter-control-name"], [id^="filter-name-"], label',
    )].filter(label => isVisible(label)
      && normalize(label.textContent).replace(/\s*\*$/, '') === normalize(name));
    const inputs = new Set();
    for (const label of labels) {
      const id = label.htmlFor || label.id.replace(/^filter-name-/, '');
      const linked = id && document.getElementById(id);
      if (linked && linked.matches(formControls) && isVisible(linked)) {
        inputs.add(linked);
        continue;
      }

      const item = label.closest('.ant-form-item');
      const candidates = item && [...item.querySelectorAll(formControls)].filter(isVisible);
      if (candidates?.length === 1) inputs.add(candidates[0]);
    }
    if (inputs.size !== 1) return null;
    const [input] = inputs;
    const select = input.closest('.ant-select');
    return select && !input.disabled && !select.classList.contains('ant-select-disabled')
      ? { input, select }
      : null;
  }

  function selected({ select }) {
    const item = select.querySelector('.ant-select-selection-item');
    return item?.title || item?.textContent.trim() || '';
  }

  function isoDate(text) {
    const value = text.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    if (/^\d{2}\.\d{2}\.\d{4}$/.test(value)) return value.split('.').reverse().join('-');
    return '';
  }

  function dateOption(date, current) {
    const local = date.split('-').reverse().join('.');
    const searches = current.includes('-') ? [date, local] : [local, date];
    return { searches, matches: label => isoDate(label) === date };
  }

  async function waitFor(getValue, timeout) {
    const deadline = performance.now() + timeout;
    do {
      const value = getValue();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 40));
    } while (performance.now() < deadline);
    return null;
  }

  function dropdownFor({ input }) {
    if (input.getAttribute('aria-expanded') !== 'true') return null;
    const listbox = document.getElementById(input.getAttribute('aria-controls'));
    const dropdown = listbox?.closest('.ant-select-dropdown');
    if (isVisible(dropdown) && !dropdown.classList.contains('ant-select-dropdown-hidden')) return dropdown;

    // A portal normally contains the listbox. Some versions render it inline.
    const candidates = [...document.querySelectorAll('.ant-select-dropdown')]
      .filter(node => isVisible(node) && !node.classList.contains('ant-select-dropdown-hidden'));
    return candidates.length === 1 ? candidates[0] : null;
  }

  function setSearch(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function findOption(filter, matches) {
    const dropdown = dropdownFor(filter);
    if (!dropdown) return null;
    // The virtual list has a separate accessibility mirror with no click handler.
    const options = [...dropdown.querySelectorAll('.ant-select-item-option')];
    return options.find(option => isVisible(option)
      && !option.classList.contains('ant-select-item-option-disabled')
      && option.getAttribute('aria-disabled') !== 'true'
      && [option.title, option.querySelector('.ant-select-item-option-content')?.textContent,
        option.textContent].some(label => label && matches(label.trim())));
  }

  async function setFilter(name, { searches, matches }) {
    const filter = findFilter(name);
    if (!filter) return false;
    if (matches(selected(filter))) return true;
    const { input, select } = filter;
    if (searches.length === 0) {
      const clear = select.querySelector('.ant-select-clear');
      clear?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      return !!await waitFor(() => matches(selected(filter)), 800);
    }

    select.scrollIntoView({ block: 'nearest' });
    const selector = select.querySelector('.ant-select-selector');
    if (!selector) return false;

    try {
      if (input.getAttribute('aria-expanded') !== 'true') {
        selector.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        input.focus({ preventScroll: true });
      }
      if (!await waitFor(() => dropdownFor(filter), 3000)) return false;
      let option = findOption(filter, matches);
      for (const search of searches) {
        if (option) break;
        if (input.readOnly) return false;
        setSearch(input, search);
        option = await waitFor(() => findOption(filter, matches), 3000);
      }
      if (!option) return false;
      option.click();
      return !!await waitFor(() => {
        const current = findFilter(name);
        return current && matches(selected(current));
      }, 1000);
    } finally {
      if (input.getAttribute('aria-expanded') === 'true') {
        input.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true,
        }));
      }
      input.blur();
    }
  }

  if (grain) {
    const labels = grainLabels[grain];
    if (!labels) return failure('Неизвестный шаг сравнения.');
    const matches = text => labels.some(label => normalize(text) === normalize(label));
    if (!await setFilter('Шаг', { searches: [labels[0], labels[1]], matches })) {
      return failure(`Не удалось выбрать «${labels[0]}» в фильтре «Шаг».`);
    }
    return { ok: true, message: `Шаг сравнения — ${labels[0]}. Нажмите Apply filters на дашборде.` };
  }

  const pairs = datePairs.map(fields => ({
    fields,
    from: findFilter(fields.start),
    until: findFilter(fields.end),
  })).filter(({ from, until }) => from && until && from.input !== until.input);
  if (pairs.length > 1) {
    return failure('На дашборде открыты две пары полей даты. Сверните лишний блок фильтров.');
  }
  if (!pairs.length) {
    return failure(dashboardPeriod
      ? 'Откройте панель фильтров с парой «От» / «До» или «Дата запроса (от)» / «Дата запроса (до)».'
      : 'Откройте блок «Период» в панели фильтров Superset.');
  }
  const [{ fields, from, until }] = pairs;
  const previous = { start: selected(from), end: selected(until) };
  const dates = { start, end };
  const previousEnd = isoDate(previous.end);
  const order = previousEnd && previousEnd <= start ? ['end', 'start'] : ['start', 'end'];
  let problem = '';
  for (const field of order) {
    const option = dateOption(dates[field], previous[field]);
    if (await setFilter(fields[field], option)) continue;
    problem = `Не удалось выбрать ${option.searches[0]} в поле «${fields[field]}».`;
    break;
  }
  if (!problem) {
    const bothSet = order.every(field => {
      const current = findFilter(fields[field]);
      return current && isoDate(selected(current)) === dates[field];
    });
    if (bothSet) {
      return { ok: true, message: dashboardPeriod
        ? `Поля «${fields.start}» и «${fields.end}» заполнены. Нажмите Apply filters на дашборде.`
        : 'Даты сравнения заполнены. Нажмите Apply filters на дашборде.' };
    }
    problem = 'Superset изменил одну из дат после выбора.';
  }

  let restored = true;
  for (const field of order.reverse()) {
    const original = previous[field];
    const matches = text => normalize(text) === normalize(original);
    if (!await setFilter(fields[field], { searches: original ? [original] : [], matches })) {
      restored = false;
    }
  }
  return failure(restored ? problem : `${problem} Проверьте оба поля перед применением фильтров.`);
}
