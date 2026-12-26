const scheduleForm = document.getElementById('scheduleForm');
const scheduleDate = document.getElementById('scheduleDate');
const scheduleTime = document.getElementById('scheduleTime');
const scheduleTimeValue = document.getElementById('scheduleTimeValue');
const scheduleTimePicker = document.getElementById('scheduleTimePicker');
const scheduleHours = document.getElementById('scheduleHours');
const scheduleMinutes = document.getElementById('scheduleMinutes');
const scheduleService = document.getElementById('scheduleService');
const scheduleAction = document.getElementById('scheduleAction');
const scheduleSubmit = document.getElementById('scheduleSubmit');
const scheduleBody = document.getElementById('scheduleBody');
const scheduleMessage = document.getElementById('scheduleMessage');
const scheduleServiceStatus = document.getElementById('scheduleServiceStatus');
const scheduleRetryServices = document.getElementById('scheduleRetryServices');
const scheduleEndpoint = '/api/service-schedule';
const scheduleTimeStorageKey = 'oneS.schedule.time';
const moscowTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'short'
});
const moscowInputTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
let scheduleSession;

function showScheduleMessage(message, error = false) {
  scheduleMessage.textContent = message;
  scheduleMessage.dataset.error = String(error);
}

function setScheduleTime(value) {
  scheduleTime.value = value;
  scheduleTimeValue.textContent = value;
}

for (const [select, count] of [[scheduleHours, 24], [scheduleMinutes, 60]]) {
  for (let index = 0; index < count; index++) {
    const value = String(index).padStart(2, '0');
    select.add(new Option(value, value));
  }
  select.addEventListener('change', () => {
    const time = scheduleHours.value + ':' + scheduleMinutes.value;
    setScheduleTime(time);
    try { localStorage.setItem(scheduleTimeStorageKey, time); } catch { /* Storage can be blocked. */ }
  });
}

scheduleTimePicker.addEventListener('beforetoggle', event => {
  const opening = event.newState === 'open';
  scheduleTime.setAttribute('aria-expanded', String(opening));
  if (opening) [scheduleHours.value, scheduleMinutes.value] = scheduleTime.value.split(':');
});

function readScheduleTime() {
  try {
    const time = localStorage.getItem(scheduleTimeStorageKey);
    return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : '';
  } catch {
    return '';
  }
}

function setScheduleDateTime() {
  const now = Date.now();
  const [today] = moscowInputTime.format(now).split(' ');
  scheduleDate.min = today;
  if (scheduleDate.value >= today) return;

  const time = scheduleTime.value || readScheduleTime();
  if (time) {
    scheduleDate.value = Date.parse(today + 'T' + time + ':00+03:00') > now
      ? today
      : moscowInputTime.format(now + 86_400_000).split(' ')[0];
    setScheduleTime(time);
    return;
  }

  const suggested = Math.ceil((now + 15 * 60_000) / 60_000) * 60_000;
  const [date, suggestedTime] = moscowInputTime.format(suggested).split(' ');
  scheduleDate.value = date;
  setScheduleTime(suggestedTime);
}

function openSchedule() {
  if (scheduleSession) return;
  scheduleSession = { controller: new AbortController(), services: [] };
  setScheduleDateTime();
  renderTableState(scheduleBody, 6, 'Загружаем задания…', { loading: true });
  loadScheduleServices();
  refreshScheduledJobs();
}

function closeSchedule() {
  if (scheduleTimePicker.matches(':popover-open')) scheduleTimePicker.hidePopover();
  scheduleSession?.controller.abort();
  scheduleSession = null;
  scheduleBody.replaceChildren();
  scheduleService.options.length = 1;
  scheduleService.disabled = scheduleSubmit.disabled = true;
  scheduleServiceStatus.textContent = '';
  scheduleRetryServices.hidden = true;
  showScheduleMessage('');
}

async function scheduleResponse(response, fallback) {
  if (response.ok) return response;
  const body = await response.json().catch(() => ({}));
  throw new Error(body.error || fallback);
}

async function loadScheduleServices() {
  const session = scheduleSession;
  if (!session || session.loadingServices) return;
  session.loadingServices = true;
  scheduleRetryServices.hidden = true;
  scheduleServiceStatus.textContent = 'Загружаем службы 1С…';
  try {
    const response = await scheduleResponse(
      await adminFetch('/api/services', { signal: session.controller.signal }),
      'Не удалось получить список служб 1С.'
    );
    const services = await response.json();
    if (scheduleSession !== session) return;
    session.services = services.filter(service => service.host && service.serviceName);
    const options = session.services.map((service, index) => new Option(scheduleServiceLabel(service), String(index)));
    scheduleService.replaceChildren(new Option('Выберите сервер и службу', ''), ...options);
    scheduleService.disabled = scheduleSubmit.disabled = options.length === 0;
    scheduleServiceStatus.textContent = options.length ? '' : 'Нет доступных служб 1С.';
    scheduleRetryServices.hidden = options.length > 0;
  } catch (error) {
    if (scheduleSession !== session) return;
    scheduleServiceStatus.textContent = error.message;
    scheduleRetryServices.hidden = false;
  } finally {
    session.loadingServices = false;
  }
}

function scheduleEndpointLabel(service) {
  const port = service.clusterPort ? ':' + service.clusterPort : '';
  const environment = service.environment ? ' (' + service.environment + ')' : '';
  return service.host + port + environment;
}

function scheduleServiceLabel(service) {
  return scheduleEndpointLabel(service) + ' · ' + (service.displayName || service.serviceName);
}

function buildScheduleRow(job) {
  const row = document.createElement('tr');
  const time = document.createElement('time');
  time.dateTime = job.scheduledAt;
  time.textContent = moscowTime.format(new Date(job.scheduledAt));
  row.insertCell().append(time);
  const target = row.insertCell();
  target.className = 'schedule-target';
  const service = document.createElement('span');
  service.textContent = job.displayName || job.serviceName;
  service.title = service.textContent;
  service.className = 'table-ellipsis';
  const server = document.createElement('small');
  server.textContent = scheduleEndpointLabel(job);
  server.title = server.textContent;
  server.className = 'table-ellipsis';
  target.append(service, server);
  row.insertCell().textContent = job.action === 'restart-clean-cache' ? 'Перезапуск с очисткой кэша' : 'Перезапуск';
  const statusCell = row.insertCell();
  const status = document.createElement('span');
  status.dataset.status = job.status;
  status.textContent = job.status === 'running' ? 'Выполняется' : 'Запланировано';
  statusCell.append(status);
  const owner = row.insertCell();
  owner.textContent = job.createdBy || '—';
  owner.title = owner.textContent;
  const actionCell = row.insertCell();
  if (job.status === 'pending') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-dark btn-sm';
    button.dataset.job = job.id;
    button.textContent = 'Отменить';
    button.setAttribute('aria-label', 'Отменить задание на ' + time.textContent + ', ' + job.host);
    actionCell.append(button);
  } else {
    actionCell.textContent = '—';
  }
  return row;
}

async function refreshScheduledJobs() {
  const session = scheduleSession;
  if (!session || session.loadingJobs || session.mutating) return;
  session.loadingJobs = true;
  try {
    const response = await scheduleResponse(
      await adminFetch(scheduleEndpoint, { signal: session.controller.signal }),
      'Не удалось получить список заданий.'
    );
    const jobs = await response.json();
    if (scheduleSession !== session || session.mutating) return;
    const snapshot = JSON.stringify(jobs);
    if (session.snapshot === snapshot) return;
    session.snapshot = snapshot;
    if (!jobs.length) {
      renderTableState(scheduleBody, 6, 'Заданий пока нет');
      return;
    }
    const focusedJob = scheduleBody.contains(document.activeElement) ? document.activeElement.dataset.job : null;
    scheduleBody.replaceChildren(...jobs.map(buildScheduleRow));
    if (focusedJob) {
      const button = Array.from(scheduleBody.querySelectorAll('[data-job]')).find(item => item.dataset.job === focusedJob);
      if (button) button.focus();
      else scheduleBody.closest('[tabindex]').focus();
    }
  } catch (error) {
    if (scheduleSession !== session || session.mutating) return;
    if (session.snapshot !== 'unavailable') {
      session.snapshot = 'unavailable';
      renderTableState(scheduleBody, 6, 'Список заданий недоступен', { detail: error.message, retry: refreshScheduledJobs });
    }
  } finally {
    session.loadingJobs = false;
  }
}

scheduleRetryServices.addEventListener('click', loadScheduleServices);
setInterval(() => {
  if (scheduleSession && !document.hidden) refreshScheduledJobs();
}, 4000);

scheduleForm.addEventListener('submit', async event => {
  event.preventDefault();
  const session = scheduleSession;
  if (!session || session.mutating || !scheduleService.value) return;
  const service = session.services[Number(scheduleService.value)];
  const scheduledAt = scheduleDate.value + 'T' + scheduleTime.value + ':00+03:00';
  const timestamp = Date.parse(scheduledAt);
  if (!Number.isFinite(timestamp) || timestamp <= Date.now()) {
    showScheduleMessage('Укажите дату и время в будущем.', true);
    scheduleTime.focus();
    return;
  }
  session.mutating = scheduleSubmit.disabled = true;
  showScheduleMessage('Сохраняем задание…');
  try {
    await scheduleResponse(await adminFetch(scheduleEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: service.host, serviceName: service.serviceName, action: scheduleAction.value, scheduledAt })
    }), 'Не удалось запланировать задание.');
    if (scheduleSession !== session) return;
    scheduleService.value = '';
    scheduleAction.value = '';
    showScheduleMessage('Задание запланировано.');
  } catch (error) {
    if (scheduleSession === session) showScheduleMessage(error.message, true);
  } finally {
    session.mutating = false;
    if (scheduleSession === session) {
      scheduleSubmit.disabled = scheduleService.disabled;
      refreshScheduledJobs();
    }
  }
});

scheduleBody.addEventListener('click', async event => {
  const button = event.target.closest('button[data-job]');
  const session = scheduleSession;
  if (!button || !session || session.mutating || !window.confirm('Отменить это задание?')) return;
  session.mutating = button.disabled = true;
  showScheduleMessage('Отменяем задание…');
  try {
    await scheduleResponse(await adminFetch(scheduleEndpoint + '/' + encodeURIComponent(button.dataset.job), {
      method: 'DELETE'
    }), 'Не удалось отменить задание.');
    if (scheduleSession === session) showScheduleMessage('Задание отменено.');
  } catch (error) {
    if (scheduleSession === session) showScheduleMessage(error.message, true);
  } finally {
    session.mutating = button.disabled = false;
    if (scheduleSession === session) refreshScheduledJobs();
  }
});
