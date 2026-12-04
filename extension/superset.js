// Chrome serializes this whole function when it runs it in the active tab.
export async function orderDateFilter({ start, end } = {}) {
  const headingText = /^(Edit time range|Редактировать (диапазон дат|временной диапазон|диапазон времени))$/i;
  const startText = /^(Start \(inclusive\)|Начало \(включительно\))$/i;
  const endText = /^(End \(exclusive\)|Конец \(исключительно\)|Конец \(не включительно\))$/i;
  const applyText = /^(Apply|Применить)$/i;
  const cancelText = /^(Cancel|Отмена)$/i;
  const inputSelector = 'input:not([role="combobox"]):is([type="text"], [type="date"], :not([type]))';
  const pickerSelector = '.ant-picker, .rc-picker';
  const pickerInputSelector = ':is(.ant-picker-input, .rc-picker-input, [class$="-picker-input"]) input';
  const calendarSelector = '.ant-picker-dropdown, .rc-picker-dropdown, [class$="-picker-dropdown"]';
  const nextTask = () => new Promise(resolve => setTimeout(resolve, 0));
  const failure = message => ({ ok: false, message });
  const rangeLabel = /^(\d{4}-\d{2}-\d{2})(?:[ T]00:00(?::00)?)?\s*(?:≤|<=)\s*[^<>≤≥]+?\s*<\s*(\d{4}-\d{2}-\d{2})(?:[ T]00:00(?::00)?)?$/;

  function isVisible(element) {
    return element.getClientRects().length > 0
      && getComputedStyle(element).visibility === 'visible'
      && !element.closest('[hidden], [aria-hidden="true"]');
  }

  function matchesText(element, pattern) {
    const ownText = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
      .map(node => node.textContent).join('').trim();
    return isVisible(element) && (pattern.test(element.textContent.trim()) || pattern.test(ownText));
  }

  function findOrderTrigger() {
    const triggers = [...document.querySelectorAll('[data-test="time-range-trigger"]')].filter(isVisible);
    const labeled = triggers.filter(trigger => (trigger.getAttribute('aria-labelledby') || '').split(/\s+/)
      .some(id => document.getElementById(id)?.textContent.trim() === 'Дата создания заказа'));
    const candidates = labeled.length ? labeled : triggers.filter(trigger => {
      const item = trigger.closest('.ant-form-item');
      const label = item?.querySelector('[data-test="filter-control-name"], label');
      return label?.textContent.trim().replace(/\s*\*$/, '') === 'Дата создания заказа';
    });
    return candidates.length === 1 ? candidates[0] : null;
  }

  function readRange(trigger) {
    const label = trigger.querySelector('.date-label-content')?.textContent || trigger.getAttribute('label');
    const match = rangeLabel.exec(label?.trim() || '');
    const isDate = value => {
      const parsed = new Date(value);
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    };
    if (!match || !isDate(match[1]) || !isDate(match[2]) || match[1] >= match[2]) {
      return failure('Сначала задайте период из целых дней в поле «Дата создания заказа».');
    }
    return { ok: true, start: match[1], end: match[2] };
  }

  function editorButton(editor, pattern) {
    return [...editor.querySelectorAll('button')].find(button => matchesText(button, pattern));
  }

  function applyButton(editor) {
    return editor.querySelector('button[data-test="time-range-apply-button"]') || editorButton(editor, applyText);
  }

  function findEditors() {
    const editors = new Set(document.querySelectorAll('.time-range-popover'));
    // Older and customized versions can use the default Ant Design class.
    for (const heading of document.querySelectorAll(
      '.ant-popover-title, .ant-modal-title, [role="dialog"] :is(h1, h2, h3)',
    )) {
      if (matchesText(heading, headingText)) {
        const editor = heading.closest('.ant-popover, .ant-modal, [role="dialog"]');
        if (editor) editors.add(editor);
      }
    }
    return [...editors].filter(editor => isVisible(editor) && applyButton(editor));
  }

  function linkedEditor(trigger, editors) {
    const control = trigger.closest('[data-test="form-item-value"]') || trigger;
    const links = [trigger, ...control.querySelectorAll('[aria-controls], [aria-describedby]')];
    return editors.find(editor => links.some(element =>
      ['aria-controls', 'aria-describedby'].some(attribute => (element.getAttribute(attribute) || '')
        .split(/\s+/).some(id => {
          const target = document.getElementById(id);
          return target && editor.contains(target);
        }))));
  }

  async function waitFor(getValue, timeout = 2500) {
    const deadline = performance.now() + timeout;
    do {
      const value = getValue();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 40));
    } while (performance.now() < deadline);
    return null;
  }

  function findField(inputs, labels, oppositeLabels, pattern) {
    const directlyLabeled = inputs.filter(input => {
      const ariaLabel = input.getAttribute('aria-label') || '';
      const referencedLabels = (input.getAttribute('aria-labelledby') || '')
        .split(/\s+/)
        .map(id => document.getElementById(id)?.textContent.trim())
        .join(' ')
        .trim();
      return pattern.test(ariaLabel.trim()) || pattern.test(referencedLabels)
        || [...(input.labels || [])].some(label => matchesText(label, pattern));
    });
    if (directlyLabeled.length === 1) return directlyLabeled[0];
    if (directlyLabeled.length > 1) return null;

    // Superset can place a mode select between the label and the date picker.
    // Skip that select and keep each date input on its own side of the range.
    const follows = (first, second) =>
      !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    const fields = new Set();
    for (const label of labels) {
      const input = inputs.find(candidate => follows(label, candidate));
      if (input && !oppositeLabels.some(opposite => follows(label, opposite) && follows(opposite, input))) {
        fields.add(input);
      }
    }
    return fields.size === 1 ? [...fields][0] : null;
  }

  function isPicker(input) {
    return input.matches(pickerInputSelector) || !!input.closest(pickerSelector);
  }

  function isReadOnly(input) {
    return input.readOnly || input.getAttribute('aria-readonly') === 'true';
  }

  function findFields(editor) {
    const inputs = [...editor.querySelectorAll(`${inputSelector}, ${pickerInputSelector}`)].filter(isVisible);
    const labels = [...editor.querySelectorAll('label, div, span')];
    const startLabels = labels.filter(label => matchesText(label, startText));
    const endLabels = labels.filter(label => matchesText(label, endText));
    const first = findField(inputs, startLabels, endLabels, startText);
    const last = findField(inputs, endLabels, startLabels, endText);
    if (first && last && first !== last) return [first, last];

    // Some themes put the two captions and the two calendars in separate rows.
    // Only fall back to DOM order for two separate DatePickers in this editor.
    const pickers = inputs.filter(isPicker);
    if (pickers.length !== 2) return [];
    const [startPicker, endPicker] = pickers;
    const startWidget = startPicker.closest(pickerSelector) || startPicker.parentElement;
    const endWidget = endPicker.closest(pickerSelector) || endPicker.parentElement;
    if (startWidget !== endWidget && !startPicker.closest('.ant-picker-range, .rc-picker-range')
        && !endPicker.closest('.ant-picker-range, .rc-picker-range')) return pickers;
    return [];
  }

  function formatForField(input, date) {
    if (!isPicker(input)) return date;
    const hint = input.value || input.placeholder;
    const time = hint.match(/[ T](?:\d{2}|HH):(?:\d{2}|mm)(?::(?:\d{2}|ss))?/);
    const suffix = time
      ? `${time[0][0]}00:00${time[0].length === 9 ? ':00' : ''}`
      : '';
    if (/^(?:\d{2}|DD)\.(?:\d{2}|MM)\.(?:\d{4}|YYYY)/.test(hint)) {
      return date.split('-').reverse().join('.') + suffix;
    }
    return date + suffix;
  }

  function monthIndex(isoDate) {
    const [year, month] = isoDate.split('-').map(Number);
    return year * 12 + month;
  }

  function openCalendars() {
    return [...document.querySelectorAll(calendarSelector)].filter(calendar =>
      isVisible(calendar) && ![...calendar.classList].some(name => name.endsWith('-picker-dropdown-hidden')));
  }

  async function selectCalendarDate(input, date) {
    const existing = new Set(openCalendars());
    const alreadyFocused = document.activeElement === input;
    input.focus();
    input.click();
    let calendar;
    for (let attempt = 0; attempt < 15 && !calendar; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 30));
      const candidates = openCalendars();
      const opened = candidates.filter(candidate => !existing.has(candidate));
      if (opened.length === 1) calendar = opened[0];
      else if (alreadyFocused && candidates.length === 1) calendar = candidates[0];
    }
    if (!calendar) return false;

    for (let step = 0; step < 40 && isVisible(calendar); step++) {
      const cells = [...calendar.querySelectorAll('td[title]')].filter(cell =>
        [...cell.classList].some(name => name.endsWith('-cell-in-view')));
      const target = cells.find(cell => cell.title === date || cell.title === date.split('-').reverse().join('.'));
      if (target) {
        if ([...target.classList].some(name => name.endsWith('-cell-disabled'))
            || target.getAttribute('aria-disabled') === 'true') return false;
        const timeColumns = calendar.querySelectorAll('ul[class$="-time-panel-column"]');
        for (const column of timeColumns) {
          const zero = column.querySelector('li[data-value="0"]');
          if (!zero || [...zero.classList].some(name => name.endsWith('-cell-disabled'))) return false;
          if ([...zero.classList].some(name => name.endsWith('-cell-selected'))) continue;
          zero.click();
          await nextTask();
        }
        target.click();
        await nextTask();
        const confirm = calendar.querySelector('[class$="-picker-ok"] button');
        if (confirm && isVisible(confirm)) confirm.click();
        await nextTask();
        input.blur();
        return true;
      }

      const title = cells[0]?.title;
      const current = /^\d{2}\.\d{2}\.\d{4}$/.test(title)
        ? title.split('.').reverse().join('-')
        : title;
      if (!current || !/^\d{4}-\d{2}-\d{2}$/.test(current)) return false;
      const difference = monthIndex(date) - monthIndex(current);
      if (difference === 0) return false;
      const direction = difference > 0 ? 'next' : 'prev';
      const prefix = Math.abs(difference) >= 12 ? 'super-' : '';
      const navigate = calendar.querySelector(`button[class$="-header-${prefix}${direction}-btn"]`);
      if (!navigate || !isVisible(navigate) || navigate.disabled) return false;
      navigate.click();
      await nextTask();
    }
    return false;
  }

  function hasValue(input, value) {
    return input.isConnected && input.value === value && input.getAttribute('aria-invalid') !== 'true';
  }

  async function fill(input, value, date) {
    if (input.value === value) return true;
    const picker = isPicker(input);
    if (isReadOnly(input)) {
      return picker && await selectCalendarDate(input, date)
        && !!await waitFor(() => hasValue(input, value), 800);
    }
    if (picker) {
      input.focus();
      await nextTask();
    }
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTask();
    if (picker) {
      input.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        bubbles: true,
        cancelable: true,
      }));
      await nextTask();
      input.blur();
      await nextTask();
    }
    if (hasValue(input, value)) return true;
    return picker && await selectCalendarDate(input, date)
      && !!await waitFor(() => hasValue(input, value), 800);
  }

  async function fillEditor(editor) {
    const fields = await waitFor(() => {
      const inputs = findFields(editor);
      return inputs.length === 2 ? inputs : null;
    });
    if (!fields || fields.some(input =>
      input.matches(':disabled') || (isReadOnly(input) && !isPicker(input)))) {
      return failure('Superset не показал два доступных поля даты.');
    }
    const [startField, endField] = fields;

    const first = [startField, formatForField(startField, start), start];
    const last = [endField, formatForField(endField, end), end];
    const currentEnd = /^\d{4}-\d{2}-\d{2}/.exec(endField.value)?.[0];
    const ordered = currentEnd && currentEnd <= start ? [last, first] : [first, last];
    for (const [input, value, date] of ordered) {
      if (!input.isConnected || !isVisible(editor) || !await fill(input, value, date)) {
        return failure('Superset не принял обе даты.');
      }
    }
    if (startField.value !== first[1] || endField.value !== last[1]) {
      return failure('Superset изменил даты после ввода.');
    }
    return { ok: true };
  }

  const trigger = findOrderTrigger();
  if (!trigger) return failure('Откройте блок «Период» с полем «Дата создания заказа» на дашборде.');
  if (!start && !end) return readRange(trigger);

  const lock = Symbol.for('fhss-order-range-in-progress');
  if (globalThis[lock]) return failure('FHSS уже меняет дату создания заказа.');
  const success = { ok: true, message: 'Дата создания заказа обновлена. Нажмите Apply filters на дашборде.' };
  function rangeMatches() {
    const currentTrigger = findOrderTrigger();
    const current = currentTrigger && readRange(currentTrigger);
    return current?.ok && current.start === start && current.end === end;
  }
  if (rangeMatches()) return success;

  const existing = findEditors();
  let editor = existing.length === 1 ? linkedEditor(trigger, existing) : null;
  if (existing.length && !editor) return failure('Закройте открытый редактор дат и выберите период в FHSS.');

  // Keep the native editor functional while suppressing its visual popups.
  const hidden = new Map();
  function hidePopups() {
    for (const popup of [...findEditors(), ...openCalendars()]) {
      if (hidden.has(popup)) continue;
      hidden.set(popup, [popup.style.getPropertyValue('opacity'), popup.style.getPropertyPriority('opacity')]);
      popup.style.setProperty('opacity', '0', 'important');
    }
  }
  const observer = new MutationObserver(hidePopups);
  let submitted = false;
  globalThis[lock] = true;
  try {
    observer.observe(document.body, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-hidden'],
    });
    hidePopups();
    if (!editor) {
      trigger.click();
      editor = await waitFor(() => {
        const editors = findEditors();
        return linkedEditor(trigger, editors) || (editors.length === 1 ? editors[0] : null);
      });
    }
    if (!editor) return failure('Superset не открыл редактор поля «Дата создания заказа».');

    const filled = await fillEditor(editor);
    if (!filled.ok) return filled;
    const apply = await waitFor(() => {
      const button = applyButton(editor);
      return button && isVisible(editor) && isVisible(button) && !button.matches(':disabled, [aria-disabled="true"]')
        ? button : null;
    }, 5000);
    if (!apply) return failure('Superset не разрешил применить выбранный диапазон.');
    apply.click();
    submitted = true;
    return await waitFor(rangeMatches, 5000) ? success
      : failure('Superset не подтвердил новый диапазон. Проверьте поле «Дата создания заказа».');
  } finally {
    if (editor && isVisible(editor)) {
      if (!submitted) editorButton(editor, cancelText)?.click();
      await waitFor(() => !editor.isConnected || !isVisible(editor), 600);
    }
    observer.disconnect();
    for (const [popup, [value, priority]] of hidden) popup.style.setProperty('opacity', value, priority);
    delete globalThis[lock];
  }
}
