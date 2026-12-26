function fetchWithin(url, options = {}, timeout = 12000) {
  const deadline = AbortSignal.timeout(timeout);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  return fetch(url, { ...options, signal });
}

class MultiSelectDropdown {
  constructor(containerId, options = {}) {
    this.container = document.getElementById(containerId);
    if (!this.container) return;
    this.placeholder = this.container.dataset.placeholder || 'Все';
    this.trigger = this.container.querySelector('.multiselect-trigger');
    this.label = this.container.querySelector('.multiselect-label');
    this.badge = this.container.querySelector('.multiselect-badge');
    this.menu = this.container.querySelector('.multiselect-menu');
    this.searchInput = this.container.querySelector('.multiselect-search-input');
    this.optionsContainer = this.container.querySelector('.multiselect-options');
    this.selectAllBtn = this.container.querySelector('.select-all');
    this.clearAllBtn = this.container.querySelector('.clear-all');

    this.items = [];
    this.selected = new Set();
    this.onChange = options.onChange || (() => {});

    this.init();
  }

  init() {
    if (!this.trigger) return;
    this.trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = this.container.classList.contains('open');
      document.querySelectorAll('.multiselect-dropdown.open').forEach(closeMultiSelect);
      if (isOpen) return;
      this.container.classList.add('open');
      this.trigger.setAttribute('aria-expanded', 'true');
      if (this.searchInput) {
        this.searchInput.value = '';
        this.filterOptions('');
        this.searchInput.focus();
      }
    });
    this.trigger.setAttribute('aria-expanded', 'false');
    this.menu.id = this.container.id + '-options';
    this.trigger.setAttribute('aria-controls', this.menu.id);

    if (this.menu) {
      this.menu.addEventListener('click', (e) => e.stopPropagation());
    }

    if (this.searchInput) {
      this.searchInput.addEventListener('input', (e) => {
        this.filterOptions(e.target.value.trim().toLowerCase());
      });
    }

    this.optionsContainer.addEventListener('change', event => {
      const checkbox = event.target.closest('.multiselect-checkbox');
      if (!checkbox) return;
      if (checkbox.checked) this.selected.add(checkbox.value);
      else this.selected.delete(checkbox.value);
      checkbox.closest('.multiselect-option').classList.toggle('checked', checkbox.checked);
      this.updateUI();
      this.onChange(this.getSelected());
    });

    if (this.selectAllBtn) {
      this.selectAllBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selected = new Set(this.items.map(i => i.value));
        this.updateCheckboxes();
        this.updateUI();
        this.onChange(this.getSelected());
      });
    }

    if (this.clearAllBtn) {
      this.clearAllBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selected.clear();
        this.updateCheckboxes();
        this.updateUI();
        this.onChange(this.getSelected());
      });
    }
  }

  setItems(items) {
    this.items = (items || []).map(i => typeof i === 'string' ? { value: i, label: i, count: null } : i);
    const validValues = new Set(this.items.map(i => i.value));
    this.selected = new Set([...this.selected].filter(v => validValues.has(v)));
    this.renderOptions();
    this.updateUI();
  }

  renderOptions() {
    if (!this.optionsContainer) return;
    if (this.items.length === 0) {
      this.optionsContainer.innerHTML = `<div style="padding: 10px; text-align: center; color: var(--color-warm-granite); font-size: 10.5px;">Нет элементов</div>`;
      return;
    }

    let html = '';
    this.items.forEach(item => {
      const isChecked = this.selected.has(item.value);
      const countHtml = item.count != null ? `<span class="multiselect-count">${item.count}</span>` : '';
      html += `
        <label class="multiselect-option ${isChecked ? 'checked' : ''}" data-val="${escapeHtml(item.value)}">
          <input type="checkbox" class="multiselect-checkbox" value="${escapeHtml(item.value)}" ${isChecked ? 'checked' : ''}>
          <span class="multiselect-option-text" title="${escapeHtml(item.label || item.value)}">${escapeHtml(item.label || item.value)}</span>
          ${countHtml}
        </label>
      `;
    });

    this.optionsContainer.innerHTML = html;

    this.filterOptions(this.searchInput?.value.trim().toLowerCase() || '');
  }

  updateCheckboxes() {
    if (!this.optionsContainer) return;
    this.optionsContainer.querySelectorAll('.multiselect-option').forEach(row => {
      const cb = row.querySelector('.multiselect-checkbox');
      const isChecked = this.selected.has(cb.value);
      cb.checked = isChecked;
      row.classList.toggle('checked', isChecked);
    });
  }

  filterOptions(query) {
    if (!this.optionsContainer) return;
    this.optionsContainer.querySelectorAll('.multiselect-option').forEach(row => {
      const text = row.textContent.toLowerCase();
      row.style.display = !query || text.includes(query) ? 'flex' : 'none';
    });
  }

  updateUI() {
    const total = this.items.length;
    const count = this.selected.size;

    if (count === 0 || (total > 0 && count === total)) {
      this.label.textContent = this.placeholder;
      if (this.badge) this.badge.style.display = 'none';
    } else if (count === 1) {
      const val = [...this.selected][0];
      const item = this.items.find(i => i.value === val);
      this.label.textContent = item ? item.label : val;
      if (this.badge) this.badge.style.display = 'none';
    } else {
      const shortPrefix = this.placeholder.replace('Все ', '');
      this.label.textContent = `${shortPrefix}: ${count}`;
      if (this.badge) {
        this.badge.textContent = count;
        this.badge.style.display = 'inline-block';
      }
    }
  }

  getSelected() {
    if (this.selected.size === 0 || (this.items.length > 0 && this.selected.size === this.items.length)) {
      return [];
    }
    return [...this.selected];
  }

  setSelected(values) {
    this.selected = new Set(values || []);
    this.updateCheckboxes();
    this.updateUI();
  }
}

function closeMultiSelect(dropdown) {
  dropdown.classList.remove('open');
  dropdown.querySelector('.multiselect-trigger').setAttribute('aria-expanded', 'false');
}

// Global click & Escape handlers for MultiSelect
window.addEventListener('click', (e) => {
  if (!e.target.closest('.multiselect-dropdown')) {
    document.querySelectorAll('.multiselect-dropdown.open').forEach(closeMultiSelect);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = document.querySelector('.multiselect-dropdown.open');
  if (!open) return;
  closeMultiSelect(open);
  open.querySelector('.multiselect-trigger').focus();
  e.preventDefault();
});

let state = {
  activeView: 'databases', // 'databases' or 'files'
  
  // Tab 1 (Databases) state
  page: 1,
  pageSize: 100000,
  totalPages: 1,
  total: 0,
  environment: 'ALL',
  search: '',
  cluster: '',
  sqlServer: '',
  platform: '',
  sortBy: 'cluster',
  sortDir: 'asc',
  items: [],
  selectedKeys: new Set(),
  
  // Tab 2 (Files) state
  filesPage: 1,
  filesPageSize: 100000,
  filesTotalPages: 1,
  filesTotal: 0,
  filesStatus: 'ALL',
  filesEnvironment: 'ALL',
  filesSearch: '',
  filesCluster: '',
  filesSqlServer: '',
  filesSortBy: 'size',
  filesSortDir: 'desc',
  fileItems: [],
  selectedFilesKeys: new Set(),

  // Tab 3 (Services) state
  servicesSortBy: 'displayName',
  servicesSortDir: 'asc',

  // Tab 4 (Audit) state
  auditSortBy: 'timestamp',
  auditSortDir: 'desc',

  // Tab 5 (Restore) state
  restoreSearch: '',
  restoreSortBy: 'cluster',
  restoreSortDir: 'asc',
  restoreSources: [],
  activeRestoreOperations: new Map(),
  restoreHistory: new Map(),

  selectedItem: null,
  currentDetails: null,
  lastScanTime: null,
  showMetrics: true,
  currentAdGroupName: '',
  currentAdGroupDesc: '',
  currentAdGroupMembers: []
};

// DOM elements - Header & Global
const btnScan = document.getElementById('btnScan');
const liveStatusPulse = document.getElementById('liveStatusPulse');
const metricsStrip = document.getElementById('metricsStrip');
const btnToggleMetrics = document.getElementById('btnToggleMetrics');
const btnExportExcel = document.getElementById('btnExportExcel');
const excelExportMenu = document.getElementById('excelExportMenu');
const btnExportTableExcel = document.getElementById('btnExportTableExcel');
const excelEventExportOptions = document.getElementById('excelEventExportOptions');
const btnExportSelectedEventsExcel = document.getElementById('btnExportSelectedEventsExcel');
const btnExportAllEventsExcel = document.getElementById('btnExportAllEventsExcel');
const btnExportJson = document.getElementById('btnExportJson');
const btnPrevPage = document.getElementById('btnPrevPage');
const btnNextPage = document.getElementById('btnNextPage');
const currentPageBadge = document.getElementById('currentPageBadge');
const paginationInfo = document.getElementById('paginationInfo');

// View Tab Elements
const tabBtnDatabases = document.getElementById('tabBtnDatabases');
const tabBtnFiles = document.getElementById('tabBtnFiles');
const tabBtnServices = document.getElementById('tabBtnServices');
const tabBtnSchedule = document.getElementById('tabBtnSchedule');
const tabBtnAudit = document.getElementById('tabBtnAudit');
const tabBtnRestore = document.getElementById('tabBtnRestore');
const toolbarDatabases = document.getElementById('toolbarDatabases');
const toolbarFiles = document.getElementById('toolbarFiles');
const toolbarServices = document.getElementById('toolbarServices');
const toolbarAudit = document.getElementById('toolbarAudit');
const toolbarRestore = document.getElementById('toolbarRestore');
const databasesTableView = document.getElementById('databasesTableView');
const filesTableView = document.getElementById('filesTableView');
const servicesTableView = document.getElementById('servicesTableView');
const auditTableView = document.getElementById('auditTableView');
const restoreTableView = document.getElementById('restoreTableView');
const databasesTableBody = document.getElementById('databasesTableBody');
const filesTableBody = document.getElementById('filesTableBody');
const servicesTableBody = document.getElementById('servicesTableBody');
const auditTableBody = document.getElementById('auditTableBody');
const restoreTableBody = document.getElementById('restoreTableBody');
const selectAllCheckbox = document.getElementById('selectAllCheckbox');
const selectFilesAllCheckbox = document.getElementById('selectFilesAllCheckbox');

// Secret Services Filter Elements
const servicesSearchInput = document.getElementById('servicesSearchInput');
const servicesEnvSelect = document.getElementById('servicesEnvSelect');
const servicesStatusSelect = document.getElementById('servicesStatusSelect');
const btnRefreshServices = document.getElementById('btnRefreshServices');

// Secret Audit Filter Elements
const auditSearchInput = document.getElementById('auditSearchInput');
const btnRefreshAudit = document.getElementById('btnRefreshAudit');

// Secret Restore Elements
const restoreSearchInput = document.getElementById('restoreSearchInput');
const restoreIssuesOnly = document.getElementById('restoreIssuesOnly');
const btnRefreshRestore = document.getElementById('btnRefreshRestore');
const restoreModal = document.getElementById('restoreModal');
const restoreModalClose = document.getElementById('restoreModalClose');
const btnCancelRestore = document.getElementById('btnCancelRestore');
const btnStartRestore = document.getElementById('btnStartRestore');
const restoreTargetDbName = document.getElementById('restoreTargetDbName');
const restoreTargetServer = document.getElementById('restoreTargetServer');
const restoreTargetCluster = document.getElementById('restoreTargetCluster');
const restoreSourceSelect = document.getElementById('restoreSourceSelect');
const restoreTimelineLoading = document.getElementById('restoreTimelineLoading');
const restoreTimelineControls = document.getElementById('restoreTimelineControls');
const restoreDateSelect = document.getElementById('restoreDateSelect');
const restorePointSelect = document.getElementById('restorePointSelect');
const restorePointEmpty = document.getElementById('restorePointEmpty');

// Service Confirm Modal Elements
const serviceConfirmModal = document.getElementById('serviceConfirmModal');
const confirmModalTitle = document.getElementById('confirmModalTitle');
const confirmModalClose = document.getElementById('confirmModalClose');
const confirmModalBodyText = document.getElementById('confirmModalBodyText');
const confirmModalWarning = document.getElementById('confirmModalWarning');
const confirmModalSpinner = document.getElementById('confirmModalSpinner');
const confirmModalSpinnerText = document.getElementById('confirmModalSpinnerText');
const confirmModalButtons = document.getElementById('confirmModalButtons');
const btnCancelServiceAction = document.getElementById('btnCancelServiceAction');
const btnExecuteServiceAction = document.getElementById('btnExecuteServiceAction');


// Tab 1 Filter Elements
const searchInput = document.getElementById('searchInput');
const envSelect = document.getElementById('envSelect');
const pageSizeSelect = document.getElementById('pageSizeSelect');

// MultiSelect Controllers (Tab 1)
const msCluster = new MultiSelectDropdown('clusterDropdown', {
  onChange: (vals) => {
    state.cluster = vals.join(',');
    state.page = 1;
    loadDatabases();
  }
});

const msSql = new MultiSelectDropdown('sqlDropdown', {
  onChange: (vals) => {
    state.sqlServer = vals.join(',');
    state.page = 1;
    loadDatabases();
  }
});

const msPlatform = new MultiSelectDropdown('platformDropdown', {
  onChange: (vals) => {
    state.platform = vals.join(',');
    state.page = 1;
    loadDatabases();
  }
});

// Tab 2 Filter Elements
const filesSearchInput = document.getElementById('filesSearchInput');
const filesSizesStatus = document.getElementById('filesSizesStatus');
const filesEnvSelect = document.getElementById('filesEnvSelect');
const filesPageSizeSelect = document.getElementById('filesPageSizeSelect');

// MultiSelect Controllers (Tab 2)
const msFilesCluster = new MultiSelectDropdown('filesClusterDropdown', {
  onChange: (vals) => {
    state.filesCluster = vals.join(',');
    state.filesPage = 1;
    loadFiles();
  }
});

const msFilesSql = new MultiSelectDropdown('filesSqlDropdown', {
  onChange: (vals) => {
    state.filesSqlServer = vals.join(',');
    state.filesPage = 1;
    loadFiles();
  }
});

// Selection Bar Elements
const selectionActionBar = document.getElementById('selectionActionBar');
const selectedCountBadge = document.getElementById('selectedCountBadge');
const btnCopySelected = document.getElementById('btnCopySelected');
const btnExportSelectedExcel = document.getElementById('btnExportSelectedExcel');
const btnExportSelectedJson = document.getElementById('btnExportSelectedJson');
const btnClearSelection = document.getElementById('btnClearSelection');

// Details Modal Elements
const detailsModal = document.getElementById('detailsModal');
const modalClose = document.getElementById('modalClose');
const modalTitle = document.getElementById('modalTitle');
const modalSubtitle = document.getElementById('modalSubtitle');
const clusterInfoGrid = document.getElementById('clusterInfoGrid');
const dbmsSummaryGrid = document.getElementById('dbmsSummaryGrid');
const dbmsFilesTableBody = document.getElementById('dbmsFilesTableBody');
const dbmsUsersTableBody = document.getElementById('dbmsUsersTableBody');
const infraInfoGrid = document.getElementById('infraInfoGrid');
const dbmsLoadingState = document.getElementById('dbmsLoadingState');
const dbmsContentState = document.getElementById('dbmsContentState');

// AD Group Modal Elements
const adGroupModal = document.getElementById('adGroupModal');
const adModalClose = document.getElementById('adModalClose');
const adModalGroupName = document.getElementById('adModalGroupName');
const adModalMemberCount = document.getElementById('adModalMemberCount');
const adModalGroupDesc = document.getElementById('adModalGroupDesc');
const adModalLoading = document.getElementById('adModalLoading');
const adModalContent = document.getElementById('adModalContent');
const adAddMemberBar = document.getElementById('adAddMemberBar');
const adAddMemberInput = document.getElementById('adAddMemberInput');
const adAddMemberSuggest = document.getElementById('adAddMemberSuggest');
const btnAdAddMember = document.getElementById('btnAdAddMember');
const adMembersActionsHeader = document.getElementById('adMembersActionsHeader');
const adMembersTableBody = document.getElementById('adMembersTableBody');
const adMemberSearchInput = document.getElementById('adMemberSearchInput');

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  if (type === 'error') {
    toast.style.borderColor = 'rgba(238, 96, 24, 0.6)';
    toast.style.color = 'var(--color-signal-orange)';
  } else {
    toast.style.borderColor = 'rgba(160, 202, 146, 0.4)';
    toast.style.color = 'var(--color-metric-green)';
  }
  
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3500);
}

function getFileKey(item) {
  return `${item.environment}:${item.sqlServer}:${item.sqlDbName}:${item.name}`;
}

// View Tabs Switching
function switchView(viewName) {
  if (!loginDialog.open) pendingAdminView = null;
  if (state.activeView === 'schedule' && viewName !== 'schedule') closeSchedule();
  state.activeView = viewName;
  excelExportMenu.hidePopover();
  btnExportExcel.hidden = viewName === 'schedule';
  excelEventExportOptions.hidden = viewName !== 'databases';
  btnExportTableExcel.textContent = viewName === 'databases'
    ? 'Список баз по текущим фильтрам' : 'Данные текущей вкладки';
  document.getElementById('scheduleView').hidden = viewName !== 'schedule';
  [tabBtnDatabases, tabBtnFiles, tabBtnServices, tabBtnSchedule, tabBtnAudit, tabBtnRestore].forEach(b => {
    if (!b) return;
    const active = b.dataset.view === viewName;
    b.classList.toggle('active', active);
    if (active) {
      b.setAttribute('aria-current', 'page');
      const strip = b.parentElement;
      if (strip.scrollWidth > strip.clientWidth) {
        strip.scrollLeft += b.getBoundingClientRect().left - strip.getBoundingClientRect().left
          - (strip.clientWidth - b.offsetWidth) / 2;
      }
    } else b.removeAttribute('aria-current');
  });
  if (toolbarDatabases) toolbarDatabases.style.display = viewName === 'databases' ? 'flex' : 'none';
  if (toolbarFiles) toolbarFiles.style.display = viewName === 'files' ? 'flex' : 'none';
  if (toolbarServices) toolbarServices.style.display = viewName === 'services' ? 'flex' : 'none';
  if (toolbarAudit) toolbarAudit.style.display = viewName === 'audit' ? 'flex' : 'none';
  if (toolbarRestore) toolbarRestore.style.display = viewName === 'restore' ? 'flex' : 'none';

  if (databasesTableView) databasesTableView.style.display = viewName === 'databases' ? 'block' : 'none';
  if (filesTableView) filesTableView.style.display = viewName === 'files' ? 'block' : 'none';
  if (servicesTableView) servicesTableView.style.display = viewName === 'services' ? 'block' : 'none';
  if (auditTableView) auditTableView.style.display = viewName === 'audit' ? 'block' : 'none';
  if (restoreTableView) restoreTableView.style.display = viewName === 'restore' ? 'block' : 'none';

  updateSelectionBar();
  renderPagination();

  if (viewName === 'databases') {
    makeTableResizable(document.getElementById('mainDatabasesTable'));
  } else if (viewName === 'files') {
    makeTableResizable(document.getElementById('filesDatabasesTable'));
  } else if (viewName === 'services') {
    makeTableResizable(document.getElementById('servicesTable'));
  } else if (viewName === 'schedule') {
    makeTableResizable(document.getElementById('scheduleTable'));
  } else if (viewName === 'audit') {
    makeTableResizable(document.getElementById('auditTable'));
  } else if (viewName === 'restore') {
    makeTableResizable(document.getElementById('restoreTable'));
  }

  if (viewName === 'databases') {
    loadDatabases();
  } else if (viewName === 'files') {
    loadFiles();
  } else if (viewName === 'services') {
    loadServices();
  } else if (viewName === 'schedule') {
    openSchedule();
  } else if (viewName === 'audit') {
    loadAuditLogs(true);
  } else if (viewName === 'restore') {
    loadRestoreData(true);
  }
}

tabBtnDatabases.addEventListener('click', () => switchView('databases'));
tabBtnFiles.addEventListener('click', () => requestAdminView('files', tabBtnFiles));
if (tabBtnServices) tabBtnServices.addEventListener('click', () => requestAdminView('services', tabBtnServices));
if (tabBtnAudit) tabBtnAudit.addEventListener('click', () => requestAdminView('audit', tabBtnAudit));
tabBtnSchedule.addEventListener('click', () => requestAdminView('schedule', tabBtnSchedule));
if (tabBtnRestore) tabBtnRestore.addEventListener('click', () => requestAdminView('restore', tabBtnRestore));

function loadCurrentView() {
  if (state.activeView === 'databases') {
    loadDatabases();
  } else if (state.activeView === 'files') {
    loadFiles();
  } else if (state.activeView === 'services') {
    loadServices();
  } else if (state.activeView === 'schedule') {
    refreshScheduledJobs();
  } else if (state.activeView === 'audit') {
    loadAuditLogs(true);
  } else if (state.activeView === 'restore') {
    loadRestoreData(true);
  }
}

// Load UI Config
async function loadConfig() {
  try {
    const res = await fetchWithin('/api/databases/config');
    if (res.ok) {
      const cfg = await res.json();
      const stored = localStorage.getItem('showMetrics');
      state.showMetrics = stored !== null ? (stored === 'true') : (cfg.showMetrics ?? true);
      applyMetricsVisibility();

      if (cfg.version) {
        document.getElementById('buildVersionLabel').textContent = `v${cfg.version}`;
      }

      if (cfg.buildDate) {
        const buildLabel = document.getElementById('buildDateLabel');
        if (buildLabel) buildLabel.textContent = String(cfg.buildDate).trim();
      }
    }
  } catch {
    const stored = localStorage.getItem('showMetrics');
    if (stored !== null) {
      state.showMetrics = (stored === 'true');
      applyMetricsVisibility();
    }
  }
}

function applyMetricsVisibility() {
  btnToggleMetrics.setAttribute('aria-expanded', String(state.showMetrics));
  if (state.showMetrics) {
    metricsStrip.classList.remove('collapsed');
    btnToggleMetrics.classList.add('btn-active');
    btnToggleMetrics.classList.remove('btn-ghost');
  } else {
    metricsStrip.classList.add('collapsed');
    btnToggleMetrics.classList.remove('btn-active');
    btnToggleMetrics.classList.add('btn-ghost');
  }
}

btnToggleMetrics.addEventListener('click', () => {
  state.showMetrics = !state.showMetrics;
  try { localStorage.setItem('showMetrics', String(state.showMetrics)); } catch {}
  applyMetricsVisibility();
});

// Load Stats and Check for Background Updates
async function loadStats() {
  if (statsPending) return;
  statsPending = true;
  try {
    const res = await fetchWithin('/api/databases/stats');
    if (!res.ok) throw new Error('stats');
    const stats = await res.json();
    if (!Number.isFinite(stats.totalDatabases)) throw new Error('stats');
    statsError.hidden = true;
    const empty = !stats.totalDatabases && (!stats.lastScanTime || stats.lastScanTime.startsWith('0001-01-01'));
    if (empty) {
      for (const id of ['Total', 'DevProd', 'Clusters', 'SqlServers', 'AdCoverage', 'AdCount'])
        document.getElementById('metric' + id).textContent = '—';
      document.getElementById('metricClustersSub').textContent = 'Диагностика →';
      state.lastScanTime = null;
      updateDiscoveryStatus();
      return;
    }
  
    document.getElementById('metricTotal').textContent = stats.totalDatabases ?? '—';
    document.getElementById('metricDevProd').textContent = `PROD: ${stats.prodDatabases ?? '—'} | DEV: ${stats.devDatabases ?? '—'}`;
    const totalClusters = stats.totalClusters || stats.uniqueClusters;
    const btnCount = document.getElementById('btnClusterHealthCount');
    if (btnCount) {
      btnCount.textContent = totalClusters ? `(${totalClusters})` : '';
    }
    document.getElementById('metricClusters').textContent = totalClusters ?? '—';
    const clustersSub = document.getElementById('metricClustersSub');
    if (clustersSub) {
      if (stats.totalClusters && stats.uniqueClusters != null && stats.totalClusters > stats.uniqueClusters) {
        clustersSub.textContent = `${stats.uniqueClusters} онлайн | ${stats.totalClusters - stats.uniqueClusters} пустых`;
      } else {
        clustersSub.textContent = 'Диагностика →';
      }
    }
    document.getElementById('metricSqlServers').textContent = stats.uniqueSqlServers ?? '—';
    const sqlSub = document.getElementById('metricSqlSub');
    if (sqlSub && stats.sqlServersSubtitle) {
      sqlSub.textContent = stats.sqlServersSubtitle;
    }
    document.getElementById('metricAdCoverage').textContent = stats.accessGroupCoveragePercent == null
      ? '—' : `${stats.accessGroupCoveragePercent}%`;
    document.getElementById('metricAdCount').textContent = `${stats.withAccessGroupCount ?? '—'} с группами AD`;

    const rawScanTime = stats.lastScanTime;
    const scanTime = rawScanTime && !rawScanTime.startsWith('0001-01-01') ? rawScanTime : null;
    const isNewScan = scanTime && scanTime !== state.lastScanTime;
    state.lastScanTime = scanTime;

    updateDiscoveryStatus();

    if (isNewScan) {
      loadFilters();
      if (['databases', 'files', 'restore'].includes(state.activeView)) loadCurrentView();
    }
  } catch {
    if (statsError.hidden) {
      statsError.textContent = state.lastScanTime
        ? 'Сводка не обновилась. Показаны последние полученные данные.'
        : 'Не удалось загрузить сводку. Повторяем запрос автоматически.';
      statsError.hidden = false;
    }
    liveStatusPulse.classList.add('pulse-orange');
  } finally {
    statsPending = false;
  }
}

// Load Filters
async function loadFilters() {
  try {
    const res = await fetchWithin('/api/databases/filters');
    if (!res.ok) return;
    const data = await res.json();

    // Populate Tab 1 MultiSelects
    if (typeof msCluster !== 'undefined' && msCluster) msCluster.setItems(data.clusters || []);
    if (typeof msSql !== 'undefined' && msSql) msSql.setItems(data.sqlServers || []);
    if (typeof msPlatform !== 'undefined' && msPlatform) msPlatform.setItems(data.platforms || []);

    // Populate Tab 2 MultiSelects
    if (typeof msFilesCluster !== 'undefined' && msFilesCluster) msFilesCluster.setItems(data.clusters || []);
    if (typeof msFilesSql !== 'undefined' && msFilesSql) msFilesSql.setItems(data.sqlServers || []);
  } catch (err) {
    console.error('Failed to load filters:', err);
  }
}

let databaseRequest;
let fileRequest;

function renderTableState(body, colspan, title, { loading = false, catalogSky = false, detail = '', retry } = {}) {
  if (catalogSky && body.querySelector('.catalog-wait')) return;

  body.innerHTML = `<tr class="no-hover"><td colspan="${colspan}" style="padding: 0; text-align: center">
    <div class="table-state${loading ? ' table-state-loading-strip' : ''}${catalogSky ? ' catalog-wait' : ''}${retry ? ' table-state-error' : ''}" role="${retry ? 'alert' : 'status'}">
      <strong>${escapeHtml(title)}</strong>
      ${loading && !catalogSky ? '<span class="operation-track" aria-hidden="true"></span>' : ''}
      ${detail ? `<span>${escapeHtml(detail)}</span>` : ''}
      ${retry ? '<button type="button" class="btn btn-dark">Повторить</button>' : ''}
    </div>
  </td></tr>`;
  if (catalogSky) animateCatalogSky(body.querySelector('.catalog-wait'));
  if (retry) body.querySelector('button').addEventListener('click', () => retry());
}

function animateCatalogSky(wait) {
  const scrollport = wait.closest('.table-responsive');
  const panel = scrollport.parentElement;
  const header = wait.closest('table').tHead;
  const canvas = document.createElement('canvas');
  canvas.className = 'catalog-sky';
  canvas.setAttribute('aria-hidden', 'true');
  panel.append(canvas);

  const stop = animateParticleWeb(canvas, {
    surface: scrollport,
    measure() {
      const width = scrollport.clientWidth;
      const height = Math.max(0, scrollport.clientHeight - header.offsetHeight);
      canvas.style.left = (scrollport.offsetLeft + scrollport.clientLeft) + 'px';
      canvas.style.top = (scrollport.offsetTop + scrollport.clientTop + header.offsetHeight) + 'px';
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      return { width, height };
    },
    observed: [scrollport, header],
    active: () => wait.isConnected
  });
  const observer = new MutationObserver(() => {
    if (wait.isConnected) return;
    observer.disconnect();
    stop();
    canvas.remove();
  });
  observer.observe(wait.closest('tbody'), { childList: true });
}

// Load Databases (Tab 1)
function databaseTableFilters() {
  return {
    environment: state.environment,
    search: state.search,
    cluster: state.cluster,
    sqlServer: state.sqlServer,
    platform: state.platform,
    sortBy: state.sortBy,
    sortDir: state.sortDir
  };
}

async function loadDatabases() {
  databaseRequest?.abort();
  const request = new AbortController();
  databaseRequest = request;
  const isCurrent = () => !request.signal.aborted;
  const body = databasesTableBody;
  body.closest('table').setAttribute('aria-busy', 'true');
  try {
    const params = new URLSearchParams({
      page: state.page,
      pageSize: state.pageSize,
      ...databaseTableFilters()
    });

    if (!state.items || state.items.length === 0) {
      if (!body.querySelector('.catalog-wait')) {
        renderTableState(body, 14, 'Загрузка данных…', { loading: true });
      }
    } else {
      databasesTableBody.style.opacity = '0.5';
    }

    const res = await fetchWithin(`/api/databases?${params.toString()}`, { signal: request.signal });
    if (!isCurrent()) return;
    databasesTableBody.style.opacity = '1';

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = await res.json();
    if (!isCurrent()) return;
    state.items = Array.isArray(data.items) ? data.items : [];
    state.total = data.total;
    state.totalPages = data.totalPages;

    renderTable();
    renderPagination();
    updateSortHeaders();
    updateSelectionBar();
  } catch (err) {
    if (!isCurrent()) return;
    databasesTableBody.style.opacity = '1';
    console.error('Failed to load databases:', err);
    renderTableState(body, 13, 'Не удалось загрузить базы 1С', { detail: 'Проверьте соединение и повторите запрос.', retry: loadDatabases });
  } finally {
    if (databaseRequest === request) {
      body.closest('table').removeAttribute('aria-busy');
      body.style.opacity = '1';
    }
  }
}

// Load Files & Sizes (Tab 2)
async function loadFiles(silent = false) {
  fileRequest?.abort();
  const request = new AbortController();
  fileRequest = request;
  const isCurrent = () => !request.signal.aborted;
  const body = filesTableBody;
  body.closest('table').setAttribute('aria-busy', 'true');
  try {
    const params = new URLSearchParams({
      page: state.filesPage,
      pageSize: state.filesPageSize,
      status: state.filesStatus,
      environment: state.filesEnvironment,
      search: state.filesSearch,
      cluster: state.filesCluster,
      sqlServer: state.filesSqlServer,
      sortBy: state.filesSortBy,
      sortDir: state.filesSortDir
    });

    if (!state.fileItems || state.fileItems.length === 0) {
      renderTableState(body, 10, 'Загрузка данных…', { loading: true });
    } else if (!silent) {
      filesTableBody.style.opacity = '0.5';
    }

    const res = await fetchWithin(`/api/databases/files?${params.toString()}`, { signal: request.signal }, 25000);
    if (!isCurrent()) return;
    filesTableBody.style.opacity = '1';
    if (res.status === 401 || res.status === 403) {
      loseAdminAccess();
      return;
    }

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = await res.json();
    if (!isCurrent()) return;
    const items = Array.isArray(data.items) ? data.items : [];
    const changed = !silent || JSON.stringify(items) !== JSON.stringify(state.fileItems)
      || state.filesTotal !== data.total || state.filesTotalPages !== data.totalPages;
    state.fileItems = items;
    filesSizesStatus.hidden = !data.sizesRefreshing;
    state.filesTotal = data.total;
    state.filesTotalPages = data.totalPages;

    if (changed) {
      renderFilesTable();
      renderPagination();
      updateFilesSortHeaders();
    }
  } catch (err) {
    if (!isCurrent()) return;
    filesTableBody.style.opacity = '1';
    if (res.status === 401 || res.status === 403) {
      loseAdminAccess();
      return;
    }
    console.error('Failed to load files:', err);
    if (silent && state.fileItems?.length) return;
    filesSizesStatus.hidden = true;
    renderTableState(body, 10, 'Не удалось загрузить файлы СУБД', { detail: 'Проверьте соединение и повторите запрос.', retry: loadFiles });
  } finally {
    if (fileRequest === request) {
      fileRequest = null;
      body.closest('table').removeAttribute('aria-busy');
      body.style.opacity = '1';
    }
  }
}

function updateSortHeaders() {
  document.querySelectorAll('#mainDatabasesTable th.sortable').forEach(th => {
    const field = th.dataset.sort;
    const icon = th.querySelector('.sort-icon');
    if (field === state.sortBy) {
      th.classList.add('sorted');
      th.setAttribute('aria-sort', state.sortDir === 'asc' ? 'ascending' : 'descending');
      if (icon) icon.textContent = state.sortDir === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('sorted');
      th.removeAttribute('aria-sort');
      if (icon) icon.textContent = '⇅';
    }
  });
}

function updateFilesSortHeaders() {
  document.querySelectorAll('th.sortable-files').forEach(th => {
    const field = th.dataset.sort;
    const icon = th.querySelector('.sort-icon');
    if (field === state.filesSortBy) {
      th.classList.add('sorted');
      th.setAttribute('aria-sort', state.filesSortDir === 'asc' ? 'ascending' : 'descending');
      if (icon) icon.textContent = state.filesSortDir === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('sorted');
      th.removeAttribute('aria-sort');
      if (icon) icon.textContent = '⇅';
    }
  });
}

function renderTable() {
  if (!state.items || state.items.length === 0) {
    if (!state.lastScanTime && !scanStatus?.finishedAt) {
      renderTableState(databasesTableBody, 14, 'Ожидаем результаты первого опроса', { loading: true, catalogSky: true });
      selectAllCheckbox.checked = false;
      return;
    }
    const filtered = state.search || state.environment !== "ALL" || state.cluster || state.sqlServer || state.platform;
    renderTableState(databasesTableBody, 14,
      filtered ? 'По заданным фильтрам ничего не найдено' : 'В кэше сервиса пока нет баз 1С');
    selectAllCheckbox.checked = false;
    return;
  }

  let html = '';
  const startIdx = (state.page - 1) * state.pageSize;
  let allCurrentPageSelected = true;

  state.items.forEach((b, index) => {
    const key = b.uniqueKey;
    const isSelected = state.selectedKeys.has(key);
    if (!isSelected) allCurrentPageSelected = false;

    const isProd = b.environment === 'PROD';
    const envBadge = `<span class="badge ${isProd ? 'badge-prod' : 'badge-dev'}">${escapeHtml(b.environment)}</span>`;
    
    const hasAd = b.accessGroup && b.accessGroup !== 'Отсутствует' && b.accessGroup !== '—';
    const adBadge = hasAd
      ? `<button type="button" class="badge badge-ok badge-clickable" data-ad-group="${escapeHtml(b.accessGroup)}" title="${escapeHtml(b.accessGroup)}">${escapeHtml(b.accessGroup)}</button>`
      : `<span class="badge badge-missing">Отсутствует</span>`;

    html += `
      <tr class="${isSelected ? 'selected-row' : ''}" onclick="onRowClick(event, ${index})">
        <td style="text-align: center;" onclick="event.stopPropagation();">
          <input type="checkbox" class="row-checkbox" ${isSelected ? 'checked' : ''} onchange="toggleRowSelection(${index}, this.checked)">
        </td>
        <td class="mono" style="color: var(--color-warm-granite); text-align: center;">${startIdx + index + 1}</td>
        <td class="${state.sortBy === 'env' ? 'col-sorted' : ''}">${envBadge}</td>
        <td class="${state.sortBy === 'name' ? 'col-sorted' : ''}"><strong style="color: var(--color-bone); font-weight: 500;" title="${escapeHtml(b.name)}">${escapeHtml(b.name)}</strong></td>
        <td class="${state.sortBy === 'description' ? 'col-sorted' : ''}" title="${escapeHtml(b.description || '')}">${escapeHtml(b.description || '—')}</td>
        <td class="${state.sortBy === 'cluster' ? 'col-sorted' : ''}" title="${escapeHtml(b.cluster)}"><code>${escapeHtml(b.cluster)}</code></td>
        <td class="${state.sortBy === 'platform' ? 'col-sorted' : ''}"><span class="badge badge-neutral">${escapeHtml(b.platform || '—')}</span></td>
        <td class="mono ${state.sortBy === 'serviceuser' ? 'col-sorted' : ''}" style="color: var(--color-pale-stone);" title="${escapeHtml(b.serviceUser || '—')}">${escapeHtml(b.serviceUser || '—')}</td>
        <td class="${state.sortBy === 'sql' ? 'col-sorted' : ''}" title="${escapeHtml(sqlServerTitle(b))}"><code>${escapeHtml(metadataValue(b.sqlDisplay || b.sql))}</code></td>
        <td class="${state.sortBy === 'sqldbname' ? 'col-sorted' : ''}" title="${escapeHtml([metadataValue(b.sqlDbName), b.dbmsMetadataStatus].filter(Boolean).join(' · '))}">${escapeHtml(metadataValue(b.sqlDbName))}</td>
        <td class="connection-cell">${renderConnectionPath(b, index)}</td>
        <td>${renderWebPublications(b.webPublications, index)}</td>
        <td class="${state.sortBy === 'accessgroup' ? 'col-sorted' : ''}" title="${escapeHtml(b.accessGroup)}">${adBadge}</td>
        <td style="text-align: center;">
          <button type="button" class="btn btn-dark btn-sm" data-details-index="${index}" aria-label="Подробнее о базе ${escapeHtml(b.name)}">
            Подробнее
          </button>
        </td>
      </tr>
    `;
  });

  databasesTableBody.innerHTML = html;
  selectAllCheckbox.checked = state.items.length > 0 && allCurrentPageSelected;
}

function renderFilePaths(pathString) {
  if (!pathString || pathString === '—') return '<span style="color: var(--color-warm-granite);">—</span>';
  const paths = pathString.split(';').map(p => p.trim()).filter(p => p.length > 0);
  if (paths.length === 0) return '<span style="color: var(--color-warm-granite);">—</span>';
  const extra = paths.length > 1 ? '<span class="file-path-count">+' + (paths.length - 1) + '</span>' : '';
  return '<div class="file-path" title="' + escapeHtml(paths.join('\n')) + '"><code>' + escapeHtml(paths[0]) + '</code>' + extra + '</div>';
}

function renderFilesTable() {
  if (!state.fileItems || state.fileItems.length === 0) {
    if (!state.lastScanTime && !scanStatus?.finishedAt) {
      renderTableState(filesTableBody, 10, 'Ожидаем результаты первого опроса', { loading: true });
      selectFilesAllCheckbox.checked = false;
      return;
    }
    const filtered = state.filesSearch || state.filesEnvironment !== "ALL" || state.filesStatus !== "ALL" || state.filesCluster || state.filesSqlServer;
    renderTableState(filesTableBody, 10,
      filtered ? 'По заданным фильтрам ничего не найдено' : 'Сведения о файлах СУБД пока отсутствуют');
    if (selectFilesAllCheckbox) selectFilesAllCheckbox.checked = false;
    return;
  }

  let html = '';
  const startIdx = (state.filesPage - 1) * state.filesPageSize;
  let allCurrentPageSelected = true;

  state.fileItems.forEach((f, index) => {
    const key = getFileKey(f);
    const isSelected = state.selectedFilesKeys.has(key);
    if (!isSelected) allCurrentPageSelected = false;

    const isMissing = !(f.totalSizeBytes > 0);
    const isProd = f.environment === 'PROD';
    const envBadge = `<span class="badge ${isProd ? 'badge-prod' : 'badge-dev'}">${f.environment}</span>`;

    const rowClasses = isSelected ? 'selected-row' : '';

    const sizeCellHtml = isMissing
      ? renderDbmsDiagnosticButton(f.metadataStatus, index, 'Нет данных')
      : `<strong class="mono" style="color: var(--color-metric-green);">${f.totalSizeGb || '<0,01'}</strong>`;

    const dataPathsHtml = isMissing
      ? '—'
      : renderFilePaths(f.dataFilesPath);

    const logPathsHtml = isMissing
      ? '—'
      : renderFilePaths(f.logFilesPath);

    html += `
      <tr class="${rowClasses}" onclick="onFilesRowClick(event, ${index})">
        <td style="text-align: center;" onclick="event.stopPropagation();">
          <input type="checkbox" class="row-checkbox" ${isSelected ? 'checked' : ''} onchange="toggleFilesRowSelection(${index}, this.checked)">
        </td>
        <td class="mono" style="color: var(--color-warm-granite); text-align: center;">${startIdx + index + 1}</td>
        <td class="${state.filesSortBy === 'env' ? 'col-sorted' : ''}">${envBadge}</td>
        <td class="${state.filesSortBy === 'name' ? 'col-sorted' : ''}"><strong style="color: var(--color-bone); font-weight: 500;" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</strong></td>
        <td class="${state.filesSortBy === 'cluster' ? 'col-sorted' : ''}"><code title="${escapeHtml(f.cluster || '—')}">${escapeHtml(f.cluster || '—')}</code></td>
        <td class="${state.filesSortBy === 'sql' ? 'col-sorted' : ''}"><code title="${escapeHtml(f.sqlServer)}">${escapeHtml(f.sqlServer)}</code></td>
        <td class="${state.filesSortBy === 'sqldbname' ? 'col-sorted' : ''}"><strong style="color: var(--color-bone); font-weight: 500;" title="${escapeHtml(f.sqlDbName)}">${escapeHtml(f.sqlDbName)}</strong></td>
        <td class="${state.filesSortBy === 'size' ? 'col-sorted' : ''}" style="text-align: right;">${sizeCellHtml}</td>
        <td>${dataPathsHtml}</td>
        <td>${logPathsHtml}</td>
      </tr>
    `;
  });

  filesTableBody.innerHTML = html;
  if (selectFilesAllCheckbox) {
    selectFilesAllCheckbox.checked = state.fileItems.length > 0 && allCurrentPageSelected;
  }
}

// Keep number-aware ordering consistent across database, file and audit tables.
const naturalOrder = new Intl.Collator('ru', { numeric: true });
const durationFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

function renderPagination(visibleCount) {
  btnPrevPage.parentElement.hidden = !['databases', 'files'].includes(state.activeView);
  paginationInfo.parentElement.hidden = state.activeView === 'schedule';
  if (state.activeView === 'schedule') return;
  if (state.activeView === 'audit') {
    paginationInfo.textContent = `Записей: ${visibleCount ?? filterAudit().length}`;
    currentPageBadge.textContent = '1 / 1';
    btnPrevPage.disabled = btnNextPage.disabled = true;
    return;
  }

  if (state.activeView === 'restore' || state.activeView === 'services') {
    const restore = state.activeView === 'restore';
    const count = visibleCount ?? (restore ? filterRestore().length : filterServices().length);
    paginationInfo.textContent = `${restore ? 'Баз DEV' : 'Служб'}: ${count}`;
    currentPageBadge.textContent = '1 / 1';
    btnPrevPage.disabled = true;
    btnNextPage.disabled = true;
    return;
  }
  const isDb = state.activeView === 'databases';
  const page = isDb ? state.page : state.filesPage;
  const pageSize = isDb ? state.pageSize : state.filesPageSize;
  const total = isDb ? state.total : state.filesTotal;
  const totalPages = isDb ? state.totalPages : state.filesTotalPages;

  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  paginationInfo.textContent = `Показано ${start}-${end} из ${total} ${isDb ? 'баз' : 'записей'}`;

  currentPageBadge.textContent = `${page} / ${Math.max(1, totalPages)}`;
  btnPrevPage.disabled = page <= 1;
  btnNextPage.disabled = page >= totalPages;
}

// Row Selection Logic for Databases Table
window.toggleRowSelection = function(index, checked) {
  const item = state.items[index];
  if (!item) return;
  const key = item.uniqueKey;

  if (checked) {
    state.selectedKeys.add(key);
  } else {
    state.selectedKeys.delete(key);
  }

  renderTable();
  updateSelectionBar();
};

// DBMS machine name plus the alias the cluster connects through (Consul service or DNS name), if they differ
function metadataValue(value) {
  const text = (value || '').trim();
  return !text || /^неизвестно$/i.test(text) ? '—' : text;
}

function sqlServerTitle(b) {
  const host = metadataValue(b.sqlDisplay || b.sql);
  const alias = b.sqlHost && b.sql && b.sql.toLowerCase() !== b.sqlHost.toLowerCase()
    ? b.sql : '';
  return [host, alias, b.dbmsType, b.dbmsMetadataStatus].filter(Boolean).join(' · ');
}

function renderConnectionPath(item, index) {
  const full = item.connectionPath || item.connectionPathStatus;
  if (!full) return '—';
  const title = escapeHtml(full);
  const serverPath = item.connectionPath?.match(/^(Srvr="(?:[^"]|"")*";)\s*(Ref="(?:[^"]|"")*";?)$/i);
  const display = item.connectionPath
    ? (serverPath ? serverPath.slice(1) : [full]).map(part => `<code class="table-ellipsis">${escapeHtml(part)}</code>`).join('')
    : '<span class="table-ellipsis connection-status">Путь не определён</span>';
  return `<button type="button" class="table-detail-link connection-preview" data-details-index="${index}" data-details-tab="tabCluster" title="${title}" aria-label="Путь к базе ${escapeHtml(item.name)}. Подробнее">${display}</button>`;
}

function renderWebPublications(urls, index) {
  const safeUrls = Array.isArray(urls)
    ? [...new Set(urls.filter(url => typeof url === 'string' && /^https?:\/\//i.test(url)))]
    : [];
  if (!safeUrls.length) return '<span style="color: var(--color-warm-granite);">—</span>';

  const compact = index !== undefined;
  const links = (compact ? safeUrls.slice(0, 1) : safeUrls).map(url => {
    const escaped = escapeHtml(url);
    const label = compact ? escapeHtml(url.replace(/^https?:\/\//i, '')) : escaped;
    return `<div class="pub-item"><a class="pub-link${compact ? ' table-ellipsis' : ''}" href="${escaped}" target="_blank" rel="noopener noreferrer" title="${escaped}">${label}</a></div>`;
  }).join('');
  if (!compact || safeUrls.length < 2) return links;
  return `<div class="publication-preview">${links}<button type="button" class="btn btn-dark btn-sm publication-more" data-details-index="${index}" data-details-tab="tabCluster" aria-label="Все публикации базы (${safeUrls.length})">+${safeUrls.length - 1}</button></div>`;
}

// True while the user has selected text on the page: refreshes and row toggles must not destroy it
function hasActiveTextSelection() {
  const selection = window.getSelection();
  return !!selection && !selection.isCollapsed && selection.toString().trim().length > 0;
}

// Row click toggles selection in place (no table re-render), so text can still be selected and copied.
// Clicks on interactive elements and double-clicks (word selection) are ignored.
function toggleRowInPlace(event, selectedSet, key) {
  if (hasActiveTextSelection() || event.detail > 1) return false;
  if (event.target && event.target.closest && event.target.closest('button, a, input, select, .badge-clickable')) return false;

  const selected = !selectedSet.has(key);
  if (selected) selectedSet.add(key); else selectedSet.delete(key);

  const tr = event.currentTarget;
  if (tr && tr.classList) {
    tr.classList.toggle('selected-row', selected);
    const cb = tr.querySelector('.row-checkbox');
    if (cb) cb.checked = selected;
  }
  return true;
}

window.onRowClick = function(event, index) {
  const item = state.items[index];
  if (!item) return;
  if (!toggleRowInPlace(event, state.selectedKeys, item.uniqueKey)) return;

  if (selectAllCheckbox) {
    selectAllCheckbox.checked = state.items.length > 0 && state.items.every(i => state.selectedKeys.has(i.uniqueKey));
  }
  updateSelectionBar();
};

// Row Selection Logic for Files Table
window.toggleFilesRowSelection = function(index, checked) {
  const item = state.fileItems[index];
  if (!item) return;
  const key = getFileKey(item);

  if (checked) {
    state.selectedFilesKeys.add(key);
  } else {
    state.selectedFilesKeys.delete(key);
  }

  renderFilesTable();
  updateSelectionBar();
};

window.onFilesRowClick = function(event, index) {
  const item = state.fileItems[index];
  if (!item) return;
  if (!toggleRowInPlace(event, state.selectedFilesKeys, getFileKey(item))) return;
  updateSelectionBar();
};

// Select All Checkbox Handlers
if (selectAllCheckbox) {
  selectAllCheckbox.addEventListener('change', (e) => {
    const checked = e.target.checked;
    state.items.forEach(item => {
      const key = item.uniqueKey;
      if (checked) {
        state.selectedKeys.add(key);
      } else {
        state.selectedKeys.delete(key);
      }
    });
    renderTable();
    updateSelectionBar();
  });
}

if (selectFilesAllCheckbox) {
  selectFilesAllCheckbox.addEventListener('change', (e) => {
    const checked = e.target.checked;
    state.fileItems.forEach(item => {
      const key = getFileKey(item);
      if (checked) {
        state.selectedFilesKeys.add(key);
      } else {
        state.selectedFilesKeys.delete(key);
      }
    });
    renderFilesTable();
    updateSelectionBar();
  });
}

btnClearSelection.addEventListener('click', () => {
  if (state.activeView === 'databases') {
    state.selectedKeys.clear();
    renderTable();
  } else {
    state.selectedFilesKeys.clear();
    renderFilesTable();
  }
  updateSelectionBar();
});

function updateSelectionBar() {
  btnExportSelectedEventsExcel.disabled = state.selectedKeys.size === 0;
  if (state.activeView === 'schedule') {
    selectionActionBar.classList.remove('visible');
    return;
  }
  const isDb = state.activeView === 'databases';
  const count = isDb ? state.selectedKeys.size : state.selectedFilesKeys.size;
  if (count > 0) {
    selectedCountBadge.textContent = `Выбрано: ${count}`;
    selectionActionBar.classList.add('visible');
  } else {
    selectionActionBar.classList.remove('visible');
  }
}

function getSelectedDatabaseObjects() {
  return state.items.filter(item => state.selectedKeys.has(item.uniqueKey));
}

function getSelectedFilesObjects() {
  return state.fileItems.filter(item => state.selectedFilesKeys.has(getFileKey(item)));
}

// Copy Selected rows to Clipboard (Supports both tabs)
btnCopySelected.addEventListener('click', async () => {
  if (state.activeView === 'databases') {
    const selected = getSelectedDatabaseObjects();
    if (selected.length === 0) return;

    const header = "Среда\tБаза 1С\tОписание\tКластер\tПлатформа\tПользователь службы\tСервер СУБД\tБаза в СУБД\tПубликация\tГруппа AD\tIP сервера";
    const rows = selected.map(b => 
      `${b.environment}\t${b.name}\t${b.description || ''}\t${b.cluster}\t${b.platform || ''}\t${b.serviceUser || ''}\t${b.sqlDisplay || b.sql}\t${b.sqlDbName}\t${(b.webPublications || []).join(' ')}\t${b.accessGroup}\t${b.serverIP}`
    );

    const tsv = [header, ...rows].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      showToast(`Скопировано ${selected.length} строк баз 1С в буфер обмена`, 'success');
    } catch {
      showToast('Не удалось скопировать в буфер обмена', 'error');
    }
  } else {
    const selected = getSelectedFilesObjects();
    if (selected.length === 0) return;

    const header = "Среда\tБаза 1С\tКластер 1С\tСервер СУБД\tБаза в СУБД\tОбщий размер (GB)\tФайлы данных (MDF / NDF)\tФайл журнала (LDF)";
    const rows = selected.map(f => 
      `${f.environment}\t${f.name}\t${f.cluster || ''}\t${f.sqlServer}\t${f.sqlDbName}\t${f.totalSizeGb}\t${f.dataFilesPath}\t${f.logFilesPath}`
    );

    const tsv = [header, ...rows].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      showToast(`Скопировано ${selected.length} строк файлов СУБД в буфер обмена`, 'success');
    } catch {
      showToast('Не удалось скопировать в буфер обмена', 'error');
    }
  }
});

// Export Selected to Excel (Supports both tabs)
btnExportSelectedExcel.addEventListener('click', async () => {
  if (state.activeView === 'databases') {
    const keys = [...state.selectedKeys];
    if (keys.length === 0) return;

    try {
      const res = await fetch('/api/export/excel/selected', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys, view: databaseTableFilters() })
      });

      if (res.ok) {
        const blob = await res.blob();
        downloadBlob(blob, `1C_Databases_Selected_${formatDate(new Date())}.xlsx`);
        showToast('Выбранные базы выгружены в Excel', 'success');
      } else if (res.status === 404) {
        showToast('Среди отмеченных баз нет подходящих под текущие фильтры.', 'error');
      } else {
        showToast(`Ошибка экспорта в Excel (${res.status})`, 'error');
      }
    } catch (err) {
      showToast(`Ошибка экспорта: ${err.message}`, 'error');
    }
  } else {
    const selected = getSelectedFilesObjects();
    if (selected.length === 0) return;

    try {
      const res = await fetch('/api/export/files/excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(selected)
      });

      if (res.ok) {
        const blob = await res.blob();
        downloadBlob(blob, `1C_DBMS_Files_Selected_${formatDate(new Date())}.xls`);
        showToast(`Выгружено ${selected.length} строк файлов СУБД в Excel`, 'success');
      }
    } catch (err) {
      showToast(`Ошибка экспорта: ${err.message}`, 'error');
    }
  }
});

// Export Selected to JSON (Supports both tabs)
btnExportSelectedJson.addEventListener('click', async () => {
  if (state.activeView === 'databases') {
    const selected = getSelectedDatabaseObjects();
    if (selected.length === 0) return;

    try {
      const res = await fetch('/api/export/json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(selected)
      });

      if (res.ok) {
        const blob = await res.blob();
        downloadBlob(blob, `1C_Databases_Selected_${formatDate(new Date())}.json`);
        showToast(`Выгружено ${selected.length} строк в JSON`, 'success');
      }
    } catch (err) {
      showToast(`Ошибка экспорта: ${err.message}`, 'error');
    }
  } else {
    const selected = getSelectedFilesObjects();
    if (selected.length === 0) return;

    try {
      const res = await fetch('/api/export/files/json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(selected)
      });

      if (res.ok) {
        const blob = await res.blob();
        downloadBlob(blob, `1C_DBMS_Files_Selected_${formatDate(new Date())}.json`);
        showToast(`Выгружено ${selected.length} строк файлов СУБД в JSON`, 'success');
      }
    } catch (err) {
      showToast(`Ошибка экспорта: ${err.message}`, 'error');
    }
  }
});

btnExportExcel.addEventListener('click', event => {
  if (btnExportExcel.hasAttribute('aria-disabled') || btnExportExcel.hasAttribute('aria-busy')) {
    event.preventDefault();
  }
});

function closeExcelExportMenu() {
  excelExportMenu.hidePopover();
  btnExportExcel.focus();
}

const eventExportStatus = document.getElementById('eventExportStatus');
const eventExportDetail = document.getElementById('eventExportDetail');
const eventExportCount = document.getElementById('eventExportCount');
const eventExportElapsed = document.getElementById('eventExportElapsed');
const eventExportProgress = document.getElementById('eventExportProgress');
const eventExportActions = document.getElementById('eventExportActions');
const downloadEventExport = document.getElementById('downloadEventExport');
let eventExportInProgress = false;
let eventExportStartedAt;
let eventExportFinishedAt;
let eventExportProcessed;
let eventExportDeadline;
let eventExportCanEstimate;

const operationTimers = new WeakMap();

function setOperationStatus(panel, status, returnFocus) {
  clearTimeout(operationTimers.get(panel));
  panel.hidden = !status;
  panel.dataset.state = status || '';
  if (status === 'success' || status === 'warning' || status === 'error') {
    operationTimers.set(panel, setTimeout(() => {
      if (panel.contains(document.activeElement)) returnFocus?.focus();
      setOperationStatus(panel, '');
    }, status === 'success' ? 7000 : 12000));
  }
}

document.getElementById('dismissEventExport').addEventListener('click', () => {
  setOperationStatus(eventExportStatus, '');
  btnExportExcel.focus();
});

function renderEventExportProgress(detail, status) {
  eventExportCanEstimate = status?.state === 'running' && status.processed < status.total;
  if (status?.processed !== eventExportProcessed) {
    eventExportProcessed = status?.processed;
    eventExportDeadline = eventExportCanEstimate ? estimateCompletion(status, Date.now()) : NaN;
  }
  updateOperationTimes();
  if (eventExportDetail.textContent !== detail) eventExportDetail.textContent = detail;
  if (status?.total > 0) {
    const count = `${status.processed} из ${status.total} баз`;
    if (eventExportCount.textContent !== count) eventExportCount.textContent = count;
    eventExportProgress.max = status.total;
    eventExportProgress.value = status.processed;
  } else {
    eventExportCount.textContent = '';
    eventExportProgress.removeAttribute('value');
  }
}

function exportRecentEvents(all) {
  closeExcelExportMenu();
  const keys = all ? [] : [...state.selectedKeys];
  const view = databaseTableFilters();
  if (!all && keys.length === 0) {
    showToast('Выбранные базы больше не доступны в списке.', 'error');
    return;
  }
  requestAdminAccess('Выгрузка событий 1С', async () => {
    if (eventExportInProgress) return;
    eventExportInProgress = true;
    eventExportStartedAt = Date.now();
    eventExportFinishedAt = undefined;
    btnExportExcel.setAttribute('aria-disabled', 'true');
    eventExportActions.hidden = true;
    downloadEventExport.hidden = true;
    downloadEventExport.removeAttribute('href');
    eventExportProgress.hidden = false;
    setOperationStatus(eventExportStatus, 'running');
    renderEventExportProgress('Запускаем выгрузку…');
    let errorMessage = 'Не удалось выгрузить события 1С.';
    try {
      const jobsUrl = '/api/databases/events/excel/jobs';
      const request = async (url, options) => {
        const response = await fetch(url, { cache: 'no-store', ...options });
        if (response.status === 401 || response.status === 403) {
          loseAdminAccess();
          errorMessage = 'Для выгрузки событий войдите через Active Directory.';
        } else if (response.status === 429) {
          errorMessage = 'Слишком много выгрузок. Повторите попытку позже.';
        } else if (response.status === 404) {
          if (url !== jobsUrl) {
            errorMessage = 'Файл выгрузки больше не доступен.';
          } else {
            errorMessage = all
              ? 'Нет баз по текущим фильтрам.'
              : 'Среди отмеченных баз нет подходящих под текущие фильтры.';
          }
        }
        if (!response.ok) throw new Error();
        return response;
      };
      const started = await request(jobsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all, keys, view })
      });
      const { id } = await started.json();
      const jobUrl = `${jobsUrl}/${encodeURIComponent(id)}`;
      renderEventExportProgress('Выгрузка в очереди…');
      let incomplete = 0;
      while (true) {
        const status = await (await request(jobUrl)).json();
        if (status.state === 'completed') {
          incomplete = status.incomplete;
          renderEventExportProgress('Скачиваем файл…', status);
          break;
        }
        if (status.state === 'running') {
          const detail = status.processed === status.total
            ? 'Формируем файл Excel…'
            : 'Подготавливаем события для Excel…';
          renderEventExportProgress(detail, status);
        } else if (status.state !== 'queued') {
          throw new Error();
        }
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
      const file = await request(`${jobUrl}/file`);
      if (!file.headers.get('Content-Type')?.startsWith('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) {
        throw new Error();
      }
      downloadBlob(await file.blob(), '1C_Recent_Events.xlsx');
      downloadEventExport.href = `${jobUrl}/file`;
      downloadEventExport.hidden = false;
      eventExportDetail.textContent = incomplete
        ? `Файл готов. Проблемы с чтением журналов: ${incomplete}.`
        : 'Файл Excel готов.';
      setOperationStatus(eventExportStatus, incomplete ? 'warning' : 'success', btnExportExcel);
    } catch {
      eventExportDetail.textContent = errorMessage;
      setOperationStatus(eventExportStatus, 'error', btnExportExcel);
    } finally {
      eventExportFinishedAt = Date.now();
      updateOperationTimes();
      eventExportInProgress = false;
      eventExportProgress.hidden = true;
      eventExportActions.hidden = false;
      btnExportExcel.removeAttribute('aria-disabled');
    }
  }, btnExportExcel);
}

btnExportSelectedEventsExcel.addEventListener('click', () => exportRecentEvents(false));
btnExportAllEventsExcel.addEventListener('click', () => exportRecentEvents(true));

btnExportTableExcel.addEventListener('click', async () => {
  closeExcelExportMenu();
  btnExportExcel.setAttribute('aria-disabled', 'true');
  try {
    if (state.activeView === 'databases') {
      const params = new URLSearchParams(databaseTableFilters());

      showToast('Формирование файла Excel по фильтрам...', 'info');
      const res = await fetch(`/api/export/excel?${params.toString()}`);
      if (res.ok) {
        const blob = await res.blob();
        downloadBlob(blob, `1C_Databases_Filtered_${formatDate(new Date())}.xlsx`);
        showToast('Выгрузка баз 1С в Excel успешно завершена', 'success');
      } else {
        showToast(`Ошибка экспорта в Excel (${res.status})`, 'error');
      }
    } else if (state.activeView === 'files') {
      const params = new URLSearchParams();
      if (state.filesEnvironment) params.append('environment', state.filesEnvironment);
      if (state.filesStatus) params.append('status', state.filesStatus);
      if (state.filesSearch) params.append('search', state.filesSearch);
      if (state.filesCluster) params.append('cluster', state.filesCluster);
      if (state.filesSqlServer) params.append('sqlServer', state.filesSqlServer);

      showToast('Формирование файла Excel по фильтрам...', 'info');
      const res = await fetch(`/api/export/files/excel?${params.toString()}`);
      if (res.ok) {
        const blob = await res.blob();
        downloadBlob(blob, `1C_DBMS_Files_Filtered_${formatDate(new Date())}.xls`);
        showToast('Выгрузка файлов СУБД в Excel успешно завершена', 'success');
      } else {
        showToast(`Ошибка экспорта файлов в Excel (${res.status})`, 'error');
      }
    } else if (state.activeView === 'services') {
      const items = filterServices();
      if (items.length === 0) {
        showToast('Нет данных служб 1С для экспорта', 'warning');
        return;
      }
      showToast('Экспорт служб 1С в Excel (CSV)...', 'info');
      const headers = ['№', 'Среда', 'Сервер', 'Порт', 'Служба 1С', 'Базы', 'Статус', 'Пользователь', 'Каталог кластера', 'Порт RAS'];
      const rows = items.map((s, i) => [
        i + 1,
        s.environment || '',
        s.host || '',
        s.clusterPort || '',
        s.displayName || s.serviceName || '',
        s.databaseCount ?? '',
        s.status || '',
        s.startName || '',
        s.clusterDir || '',
        (s.rasPort && s.rasPort > 0) ? s.rasPort : ''
      ]);
      downloadCsv(headers, rows, `1C_Services_${formatDate(new Date())}.csv`);
      showToast('Выгрузка служб 1С успешно завершена', 'success');
    } else if (state.activeView === 'audit') {
      const items = filterAudit();
      if (items.length === 0) {
        showToast('Журнал аудита пуст по выбранным критериям', 'warning');
        return;
      }
      showToast('Экспорт журнала аудита в Excel (CSV)...', 'info');
      const headers = ['№', 'Дата и время', 'Пользователь', 'IP клиента', 'Сервер:Порт', 'Объект', 'Действие', 'Статус', 'Время (с)', 'Подробности'];
      const rows = items.map((e, i) => {
        const portStr = (e.clusterPort && e.clusterPort > 0)
          ? `${e.host}:${e.clusterPort}`
          : ((e.rasPort && e.rasPort > 0) ? `${e.host}:${e.rasPort}` : '—');
        const durationSec = ((Number(e.durationMs) || 0) / 1000).toFixed(2);
        return [
          i + 1,
          e.timestampLocal || '',
          e.username || '',
          e.clientIp || '',
          portStr,
          e.displayName || e.serviceName || '',
          auditActionLabel(e),
          auditStatus(e).label,
          e.durationMs > 0 ? durationSec : '',
          e.errorMessage || ''
        ];
      });
      downloadCsv(headers, rows, `1C_Audit_${formatDate(new Date())}.csv`);
      showToast('Выгрузка журнала аудита успешно завершена', 'success');
    } else if (state.activeView === 'restore') {
      const items = filterRestore();
      if (items.length === 0) {
        showToast('Список баз для восстановления пуст', 'warning');
        return;
      }
      showToast('Экспорт баз для восстановления в Excel (CSV)...', 'info');
      const headers = ['№', 'Среда', 'Кластер 1С', 'База 1С', 'Сервер СУБД', 'База в СУБД'];
      const rows = items.map((b, i) => [
        i + 1,
        'DEV',
        b.cluster || '',
        b.name || '',
        b.sqlDisplay || b.sql || '',
        b.sqlDbName || ''
      ]);
      downloadCsv(headers, rows, `1C_Restore_DEV_Databases_${formatDate(new Date())}.csv`);
      showToast('Выгрузка баз для восстановления успешно завершена', 'success');
    }
  } catch (err) {
    showToast(`Ошибка экспорта: ${err.message}`, 'error');
  } finally {
    btnExportExcel.removeAttribute('aria-disabled');
  }
});

btnExportJson.addEventListener('click', async () => {
  btnExportJson.disabled = true;
  try {
    if (state.activeView === 'databases') {
      const params = new URLSearchParams();
      if (state.environment) params.append('environment', state.environment);
      if (state.search) params.append('search', state.search);
      if (state.cluster) params.append('cluster', state.cluster);
      if (state.sqlServer) params.append('sqlServer', state.sqlServer);
      if (state.platform) params.append('platform', state.platform);

      showToast('Формирование файла JSON по фильтрам...', 'info');
      const res = await fetch(`/api/export/json?${params.toString()}`);
      if (res.ok) {
        const blob = await res.blob();
        downloadBlob(blob, `1C_Databases_Filtered_${formatDate(new Date())}.json`);
        showToast('Выгрузка баз 1С в JSON успешно завершена', 'success');
      } else {
        showToast(`Ошибка экспорта в JSON (${res.status})`, 'error');
      }
    } else if (state.activeView === 'files') {
      const params = new URLSearchParams();
      if (state.filesEnvironment) params.append('environment', state.filesEnvironment);
      if (state.filesStatus) params.append('status', state.filesStatus);
      if (state.filesSearch) params.append('search', state.filesSearch);
      if (state.filesCluster) params.append('cluster', state.filesCluster);
      if (state.filesSqlServer) params.append('sqlServer', state.filesSqlServer);

      showToast('Формирование файла JSON по фильтрам...', 'info');
      const res = await fetch(`/api/export/files/json?${params.toString()}`);
      if (res.ok) {
        const blob = await res.blob();
        downloadBlob(blob, `1C_DBMS_Files_Filtered_${formatDate(new Date())}.json`);
        showToast('Выгрузка файлов СУБД в JSON успешно завершена', 'success');
      } else {
        showToast(`Ошибка экспорта файлов в JSON (${res.status})`, 'error');
      }
    } else if (state.activeView === 'services') {
      const items = filterServices();
      if (items.length === 0) {
        showToast('Нет данных служб 1С для экспорта', 'warning');
        return;
      }
      downloadJson(items, `1C_Services_${formatDate(new Date())}.json`);
      showToast('Выгрузка служб 1С в JSON успешно завершена', 'success');
    } else if (state.activeView === 'audit') {
      const items = filterAudit();
      if (items.length === 0) {
        showToast('Журнал аудита пуст по выбранным критериям', 'warning');
        return;
      }
      downloadJson(items, `1C_Audit_${formatDate(new Date())}.json`);
      showToast('Выгрузка журнала аудита в JSON успешно завершена', 'success');
    } else if (state.activeView === 'restore') {
      const items = filterRestore();
      if (items.length === 0) {
        showToast('Список баз для восстановления пуст', 'warning');
        return;
      }
      downloadBlob(new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' }), `1C_Restore_DEV_Databases_${formatDate(new Date())}.json`);
      showToast('Выгрузка баз для восстановления в JSON завершена', 'success');
    }
  } catch (err) {
    showToast(`Ошибка экспорта: ${err.message}`, 'error');
  } finally {
    btnExportJson.disabled = false;
  }
});

function downloadBlob(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

function downloadCsv(headers, rows, filename) {
  const escapeCsv = value => {
    const text = String(value ?? '');
    const cell = typeof value === 'string' && /^[\t\r\n]|^\s*[=+@-]/.test(text) ? "'" + text : text;
    return `"${cell.replace(/"/g, '""')}"`;
  };
  const csvContent = '\uFEFF' + [
    headers.map(escapeCsv).join(';'),
    ...rows.map(r => r.map(escapeCsv).join(';'))
  ].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename);
}

function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8;' });
  downloadBlob(blob, filename);
}

function formatDate(d) {
  return d.toISOString().replace(/[-:T]/g, '').slice(0, 15);
}

let isColumnResizing = false;
const COLUMN_MIN_WIDTH = 36;

function loadColumnWidths(tableId) {
  if (!tableId) return {};
  try { return JSON.parse(localStorage.getItem(columnWidthKey(tableId)) || '{}') || {}; } catch { return {}; }
}

function saveColumnWidth(tableId, index, width) {
  if (!tableId) return;
  try {
    const widths = loadColumnWidths(tableId);
    if (width == null) delete widths[index]; else widths[index] = width;
    localStorage.setItem(columnWidthKey(tableId), JSON.stringify(widths));
  } catch { }
}

function setColumnWidth(th, width) {
  th.style.width = width + 'px';
  th.style.minWidth = width + 'px';
}

function resetColumnWidth(th) {
  th.style.width = th.dataset.defaultWidth || '';
  th.style.minWidth = th.dataset.defaultMinWidth || '';
}

// Minimum in pixels and relative share of the remaining table width.
const tableColumnLayouts = {
  mainDatabasesTable: [[30], [44], [70], [122, 3], [94, 2], [112, 2], [88, 1], [120, 2], [106, 2], [106, 2], [124, 3], [112, 3], [90, 2], [104]],
  filesDatabasesTable: [[30], [44], [70], [126, 2], [112, 2], [110, 2], [112, 2], [110], [135, 4], [135, 4]],
  servicesTable: [[44], [70], [116, 2], [66], [174, 4], [64], [100, 1], [140, 3], [148, 3], [86], [162]],
  restoreTable: [[148, 4], [136, 3], [112, 2], [118, 2], [146, 1], [182]],
  scheduleTable: [[150, 1], [184, 4], [150, 2], [100, 1], [125, 2], [106]],
  auditTable: [[44], [139, 1], [134, 2], [107, 2], [123, 3], [110, 2], [103, 1], [100], [122, 3]]
};

function columnWidthKey(tableId) {
  return tableColumnLayouts[tableId] ? 'colWidths:v2:' + tableId : 'colWidths:' + tableId;
}

function fitCustomColumnWidths(table) {
  const headers = [...table.querySelectorAll('thead th')];
  const saved = loadColumnWidths(table.id);
  const layout = tableColumnLayouts[table.id];
  if (!layout) {
    headers.forEach((th, index) => { if (saved[index] && th.querySelector('.col-resizer')) setColumnWidth(th, saved[index]); });
    return;
  }
  const boxWidth = table.closest('.table-responsive').clientWidth;
  if (!boxWidth) return;
  const minimum = layout.reduce((sum, [width]) => sum + width, 0);
  const spare = Math.max(0, boxWidth - minimum);
  const requested = layout.map(([width], index) => Math.max(0, (Number(saved[index]) || width) - width));
  const requestedTotal = requested.reduce((sum, extra) => sum + extra, 0);
  const weights = layout.map(([, weight = 0], index) => saved[index] ? 0 : weight);
  if (!weights.some(Boolean)) layout.forEach(([, weight = 0], index) => { weights[index] = weight; });
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const requestedRatio = requestedTotal > spare ? spare / requestedTotal : 1;
  const free = Math.max(0, spare - requestedTotal);
  table.style.minWidth = minimum + 'px';
  let boundary = 0;
  headers.forEach((th, index) => {
    const previous = Math.round(boundary);
    boundary += layout[index][0] + requested[index] * requestedRatio + free * weights[index] / weightTotal;
    setColumnWidth(th, Math.round(boundary) - previous);
  });
}

const tableWidthObserver = new ResizeObserver(entries => {
  entries.forEach(({ target }) => {
    const table = target.querySelector('table.balanced-table');
    if (table) fitCustomColumnWidths(table);
  });
});

// Drag the divider at the right edge of a header to change the column width; the width is remembered
// per table in this browser. Double-click the divider to return the column to its original width.
function makeTableResizable(table) {
  if (!table) return;
  const layout = tableColumnLayouts[table.id];
  const thList = [...table.querySelectorAll('thead th')];
  thList.forEach((th, index) => {
    if (th.querySelector('.row-checkbox') || th.querySelector('.col-resizer')) return;
    if (layout ? !layout[index][1] : index === thList.length - 1) return;

    th.dataset.defaultWidth = th.style.width || '';
    th.dataset.defaultMinWidth = th.style.minWidth || '';

    const resizer = document.createElement('div');
    resizer.className = 'col-resizer';
    resizer.title = 'Потяните, чтобы изменить ширину. Двойной щелчок — исходная ширина';
    th.appendChild(resizer);

    let startX = 0;
    let startWidth = 0;
    let guide = null;
    let badge = null;

    const placeOverlay = (clientX, width) => {
      const box = (table.closest('.table-responsive') || table).getBoundingClientRect();
      guide.style.left = clientX + 'px';
      guide.style.top = box.top + 'px';
      guide.style.height = Math.max(0, Math.min(box.bottom, window.innerHeight) - box.top) + 'px';
      badge.textContent = `${width} px`;
      badge.style.left = (clientX + 8) + 'px';
      badge.style.top = (box.top + 6) + 'px';
    };

    // Clicks on the divider must not sort the column
    resizer.addEventListener('click', (e) => e.stopPropagation());

    resizer.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      resetColumnWidth(th);
      saveColumnWidth(table.id, index, null);
      fitCustomColumnWidths(table);
    });

    resizer.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      isColumnResizing = true;
      startX = e.clientX;
      startWidth = th.offsetWidth;
      resizer.setPointerCapture(e.pointerId);
      resizer.classList.add('resizing');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      guide = document.createElement('div');
      guide.className = 'col-resize-guide';
      badge = document.createElement('div');
      badge.className = 'col-resize-badge';
      document.body.append(guide, badge);
      placeOverlay(e.clientX, startWidth);

      let width = startWidth;
      const minimum = layout?.[index][0] ?? COLUMN_MIN_WIDTH;
      const maximum = layout ? Math.max(minimum, table.clientWidth - parseFloat(table.style.minWidth) + minimum) : Infinity;
      const onMove = (ev) => {
        width = Math.min(maximum, Math.max(minimum, Math.round(startWidth + ev.clientX - startX)));
        if (!layout) setColumnWidth(th, width);
        placeOverlay(startX + (width - startWidth), width);
      };

      const onUp = (ev) => {
        resizer.removeEventListener('pointermove', onMove);
        resizer.removeEventListener('pointerup', onUp);
        resizer.removeEventListener('pointercancel', onUp);
        try { resizer.releasePointerCapture(ev.pointerId); } catch { }
        resizer.classList.remove('resizing');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        guide?.remove();
        badge?.remove();
        guide = badge = null;
        if (ev.type === 'pointercancel' && !layout) setColumnWidth(th, startWidth);
        if (ev.type !== 'pointercancel' && width !== startWidth) saveColumnWidth(table.id, index, width);
        if (layout) fitCustomColumnWidths(table);
        // The click that ends the drag must not sort the column
        setTimeout(() => { isColumnResizing = false; }, 60);
      };

      resizer.addEventListener('pointermove', onMove);
      resizer.addEventListener('pointerup', onUp);
      resizer.addEventListener('pointercancel', onUp);
    });
  });
  if (layout) tableWidthObserver.observe(table.closest('.table-responsive'));
  fitCustomColumnWidths(table);
}

// Sorting Event Handlers for Databases
document.querySelectorAll('#mainDatabasesTable th.sortable').forEach(th => {
  th.addEventListener('click', () => {
    if (isColumnResizing) return;
    const field = th.dataset.sort;
    if (state.sortBy === field) {
      state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.sortBy = field;
      state.sortDir = 'asc';
    }
    state.page = 1;
    loadDatabases();
  });
});

// Sorting Event Handlers for Files
document.querySelectorAll('th.sortable-files').forEach(th => {
  th.addEventListener('click', () => {
    if (isColumnResizing) return;
    const field = th.dataset.sort;
    if (state.filesSortBy === field) {
      state.filesSortDir = state.filesSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.filesSortBy = field;
      state.filesSortDir = 'asc';
    }
    state.filesPage = 1;
    loadFiles();
  });
});

// Modal Maximize / Restore Controls
const modalMaximize = document.getElementById('modalMaximize');
const adModalMaximize = document.getElementById('adModalMaximize');

if (modalMaximize) {
  modalMaximize.addEventListener('click', () => {
    detailsModal.querySelector('.modal-content').classList.toggle('maximized');
  });
}

if (adModalMaximize) {
  adModalMaximize.addEventListener('click', () => {
    adGroupModal.querySelector('.modal-content').classList.toggle('maximized');
  });
}

// AD Group Members Popup (Clean Badge, No Emoji, Instant Client Cache)
window.__adGroupCache = Object.create(null);

window.openAdGroup = async function(groupName) {
  if (!groupName || groupName === '-' || groupName === 'Отсутствует' || groupName.includes('не удалось найти')) {
    showToast('Имя группы не определено', 'warning');
    return;
  }

  state.currentAdGroupName = groupName;
  state.currentAdGroupDesc = '';
  state.currentAdGroupMembers = [];

  adModalGroupName.textContent = groupName;
  adMemberSearchInput.value = '';
  adGroupModal.style.display = 'flex';
  resetAdAddMemberBar();
  refreshAdManageable(groupName);

  // Instant Cache Hit (< 1ms UI response)
  const cached = window.__adGroupCache[groupName];
  if (cached && cached.members && cached.members.length > 0) {
    state.currentAdGroupMembers = cached.members;
    state.currentAdGroupDesc = cached.description || 'Группа безопасности Active Directory';
    adModalGroupDesc.textContent = state.currentAdGroupDesc;
    adModalMemberCount.textContent = `${cached.members.length} участников`;
    adModalLoading.style.display = 'none';
    adModalContent.style.display = 'block';
    renderAdMembers(state.currentAdGroupMembers);
    return;
  }

  adModalMemberCount.textContent = 'Загрузка...';
  adModalGroupDesc.textContent = '';
  adModalLoading.style.display = 'flex';
  adModalLoading.innerHTML = `
    <span class="operation-track" aria-hidden="true"></span>
    <span>Запрос состава группы из Active Directory...</span>
  `;
  adModalContent.style.display = 'none';

  try {
    const res = await adminFetch(`/api/activedirectory/group/${encodeURIComponent(groupName)}/members`);
    if (res.ok) {
      const data = await res.json();
      const usersOnly = (data.members || []).filter(m => !m.isGroup);
      data.members = usersOnly;
      window.__adGroupCache[groupName] = data;
      // The user may have opened another group while this request was in flight
      if (state.currentAdGroupName !== groupName) return;
      state.currentAdGroupMembers = usersOnly;
      state.currentAdGroupDesc = data.description || 'Группа безопасности Active Directory';
      adModalGroupDesc.textContent = state.currentAdGroupDesc;
      adModalMemberCount.textContent = `${usersOnly.length} участников`;
      adModalLoading.style.display = 'none';
      adModalContent.style.display = 'block';
      renderAdMembers(state.currentAdGroupMembers);
    } else {
      const err = await res.json().catch(() => ({}));
      if (state.currentAdGroupName !== groupName) return;
      adModalLoading.style.display = 'flex';
      adModalLoading.innerHTML = `<span style="color: var(--color-signal-orange); padding: 20px;">${escapeHtml(err.error || 'Не удалось получить состав группы из Active Directory')}</span>`;
      adModalMemberCount.textContent = '0 участников';
    }
  } catch (err) {
    if (state.currentAdGroupName !== groupName) return;
    adModalLoading.style.display = 'flex';
    adModalLoading.innerHTML = `<span style="color: var(--color-signal-orange); padding: 20px;">Ошибка обращения к AD: ${escapeHtml(err.message)}</span>`;
  }
};

function renderAdMembers(members) {
  if (!members || members.length === 0) {
    adMembersTableBody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: #8a8380; padding: 25px 10px;">Участники не найдены</td></tr>`;
    return;
  }

  let html = '';
  members.forEach((m, idx) => {
    const isGroup = m.isGroup === true;
    const isEnabled = m.enabled !== false;
    const statusBadge = isGroup
      ? `<span class="badge badge-neutral">Группа</span>`
      : (isEnabled ? `<span class="badge badge-ok">Активен</span>` : `<span class="badge badge-missing">Отключен</span>`);

    const name = m.displayName || m.samAccountName || '—';
    const sam = m.samAccountName || '—';
    const title = m.title || '—';
    const dept = m.department || '—';
    const mail = m.email || '—';

    html += `
      <tr>
        <td class="mono ad-member-number">${idx + 1}</td>
        <td><strong style="color: #eeeeee; font-weight: 500;">${escapeHtml(name)}</strong></td>
        <td><code style="color: #b8b3b0; font-family: monospace;">${escapeHtml(sam)}</code></td>
        <td title="${escapeHtml(title)}">${escapeHtml(title)}</td>
        <td title="${escapeHtml(dept)}">${escapeHtml(dept)}</td>
        <td title="${escapeHtml(mail)}">${escapeHtml(mail)}</td>
        <td class="ad-member-status">${statusBadge}</td>
        ${adGroupManageable ? `<td class="ad-member-actions"><button type="button" class="btn btn-ghost btn-sm btn-ad-remove" data-sam="${escapeHtml(m.samAccountName || '')}" aria-label="Удалить ${escapeHtml(name)} из группы" title="Удалить ${escapeHtml(name)} из группы">✕</button></td>` : ''}
      </tr>
    `;
  });

  adMembersTableBody.innerHTML = html;
}

// AD group membership management (add / remove members)
let adGroupManageable = false;
let adSelectedUser = null;
let adSuggestTimer = null;
let adSuggestSeq = 0;
let adSuggestItems = [];

function rerenderAdMembers() {
  adMemberSearchInput.dispatchEvent(new Event('input'));
}

function resetAdAddMemberBar() {
  adGroupManageable = false;
  adSelectedUser = null;
  adSuggestItems = [];
  if (adAddMemberBar) adAddMemberBar.style.display = 'none';
  if (adMembersActionsHeader) adMembersActionsHeader.style.display = 'none';
  if (adAddMemberInput) adAddMemberInput.value = '';
  if (adAddMemberSuggest) adAddMemberSuggest.style.display = 'none';
  if (btnAdAddMember) btnAdAddMember.disabled = true;
}

async function refreshAdManageable(groupName) {
  try {
    const res = await adminFetch(`/api/activedirectory/group/${encodeURIComponent(groupName)}/manageable`);
    if (!res.ok) return;
    const data = await res.json();
    if (state.currentAdGroupName !== groupName) return;
    adGroupManageable = data.manageable === true;
    if (adAddMemberBar) adAddMemberBar.style.display = adGroupManageable ? 'block' : 'none';
    if (adMembersActionsHeader) adMembersActionsHeader.style.display = adGroupManageable ? '' : 'none';
    if (adModalContent.style.display !== 'none') rerenderAdMembers();
  } catch {
    // management controls stay hidden if the check fails
  }
}

function syncAdGroupState() {
  const g = state.currentAdGroupName;
  window.__adGroupCache[g] = {
    groupName: g,
    description: state.currentAdGroupDesc,
    members: state.currentAdGroupMembers
  };
  adModalMemberCount.textContent = `${state.currentAdGroupMembers.length} участников`;
  adModalLoading.style.display = 'none';
  adModalContent.style.display = 'block';
  rerenderAdMembers();
}

function isCurrentAdMember(sam) {
  const s = (sam || '').toLowerCase();
  return state.currentAdGroupMembers.some(m => (m.samAccountName || '').toLowerCase() === s);
}

function renderAdSuggest(items) {
  adSuggestItems = items;
  if (!items.length) {
    adAddMemberSuggest.innerHTML = '<div class="ad-suggest-empty">Пользователи не найдены</div>';
    adAddMemberSuggest.style.display = 'block';
    return;
  }
  adAddMemberSuggest.innerHTML = items.map((u, idx) => {
    const member = isCurrentAdMember(u.samAccountName);
    const meta = [u.title, u.department].filter(Boolean).join(' · ');
    const flags = member
      ? '<span class="badge badge-neutral">В группе</span>'
      : (u.enabled === false ? '<span class="badge badge-missing">Отключен</span>' : '');
    return `
      <div class="ad-suggest-item ${member ? 'is-member' : ''}" data-idx="${idx}">
        <span class="ad-suggest-name">${escapeHtml(u.displayName || u.samAccountName)}</span>
        <span class="ad-suggest-sam">${escapeHtml(u.samAccountName)}</span>
        <span class="ad-suggest-meta" title="${escapeHtml(meta)}">${escapeHtml(meta)}</span>
        ${flags}
      </div>
    `;
  }).join('');
  adAddMemberSuggest.style.display = 'block';
}

function selectAdSuggest(idx) {
  const u = adSuggestItems[idx];
  if (!u || isCurrentAdMember(u.samAccountName)) return;
  adSelectedUser = u;
  adAddMemberInput.value = `${u.displayName || u.samAccountName} (${u.samAccountName})`;
  adAddMemberSuggest.style.display = 'none';
  btnAdAddMember.disabled = false;
  btnAdAddMember.focus();
}

async function addAdMember() {
  const groupName = state.currentAdGroupName;
  const typed = adAddMemberInput.value.trim();
  const sam = adSelectedUser ? adSelectedUser.samAccountName : typed;
  if (!groupName || !sam) return;
  if (!adSelectedUser && /\s/.test(sam)) {
    showToast('Выберите пользователя из списка или введите точный логин', 'warning');
    return;
  }

  btnAdAddMember.disabled = true;
  btnAdAddMember.innerHTML = '<span class="operation-track operation-track-inline" aria-hidden="true"></span> Добавление...';
  try {
    const res = await adminFetch(`/api/activedirectory/group/${encodeURIComponent(groupName)}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ samAccountName: sam })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success !== true) throw new Error(data.message || `HTTP ${res.status}`);

    if (state.currentAdGroupName === groupName && !isCurrentAdMember(sam)) {
      const added = adSelectedUser || { samAccountName: sam, displayName: sam, enabled: true };
      state.currentAdGroupMembers = [...state.currentAdGroupMembers, { ...added, isGroup: false }]
        .sort((a, b) => (a.displayName || '').localeCompare(b.displayName || '', 'ru'));
      syncAdGroupState();
    }
    adSelectedUser = null;
    adAddMemberInput.value = '';
    showToast(data.message || `${sam} добавлен в группу ${groupName}`, 'success');
  } catch (err) {
    showToast(`Не удалось добавить ${sam}: ${err.message}`, 'error');
  } finally {
    btnAdAddMember.textContent = 'Добавить в группу';
    btnAdAddMember.disabled = !adAddMemberInput.value.trim();
  }
}

async function removeAdMember(sam, btn) {
  const groupName = state.currentAdGroupName;
  if (!groupName || !sam) return;
  const member = state.currentAdGroupMembers.find(m => (m.samAccountName || '').toLowerCase() === sam.toLowerCase());
  const label = member && member.displayName ? `${member.displayName} (${sam})` : sam;
  if (!confirm(`Удалить ${label} из группы ${groupName}?`)) return;

  if (btn) btn.disabled = true;
  try {
    const res = await adminFetch(`/api/activedirectory/group/${encodeURIComponent(groupName)}/members/${encodeURIComponent(sam)}`, {
      method: 'DELETE'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success !== true) throw new Error(data.message || `HTTP ${res.status}`);

    if (state.currentAdGroupName === groupName) {
      state.currentAdGroupMembers = state.currentAdGroupMembers
        .filter(m => (m.samAccountName || '').toLowerCase() !== sam.toLowerCase());
      syncAdGroupState();
    }
    showToast(data.message || `${sam} удалён из группы ${groupName}`, 'success');
  } catch (err) {
    if (btn) btn.disabled = false;
    showToast(`Не удалось удалить ${sam}: ${err.message}`, 'error');
  }
}

if (adAddMemberInput) {
  adAddMemberInput.addEventListener('input', () => {
    adSelectedUser = null;
    const q = adAddMemberInput.value.trim();
    btnAdAddMember.disabled = q.length < 2;
    clearTimeout(adSuggestTimer);
    if (q.length < 2) {
      adAddMemberSuggest.style.display = 'none';
      return;
    }
    adSuggestTimer = setTimeout(async () => {
      const seq = ++adSuggestSeq;
      try {
        const res = await adminFetch(`/api/activedirectory/users/search?q=${encodeURIComponent(q)}`);
        const data = await res.json().catch(() => []);
        if (seq !== adSuggestSeq) return;
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        renderAdSuggest(Array.isArray(data) ? data : []);
      } catch (err) {
        if (seq !== adSuggestSeq) return;
        adAddMemberSuggest.innerHTML = `<div class="ad-suggest-empty">${escapeHtml(err.message)}</div>`;
        adAddMemberSuggest.style.display = 'block';
      }
    }, 300);
  });

  adAddMemberInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!btnAdAddMember.disabled) addAdMember();
    } else if (e.key === 'Escape') {
      adAddMemberSuggest.style.display = 'none';
    }
  });
}

if (adAddMemberSuggest) {
  adAddMemberSuggest.addEventListener('click', (e) => {
    const item = e.target.closest('.ad-suggest-item');
    if (item) selectAdSuggest(parseInt(item.dataset.idx, 10));
  });
}

if (btnAdAddMember) btnAdAddMember.addEventListener('click', addAdMember);

adMembersTableBody.addEventListener('click', (e) => {
  const btn = e.target.closest('.btn-ad-remove');
  if (btn) removeAdMember(btn.dataset.sam, btn);
});

document.addEventListener('click', (e) => {
  if (adAddMemberBar && adAddMemberSuggest && !adAddMemberBar.contains(e.target)) {
    adAddMemberSuggest.style.display = 'none';
  }
});

adMemberSearchInput.addEventListener('input', (e) => {
  const query = e.target.value.toLowerCase().trim();
  if (!query) {
    renderAdMembers(state.currentAdGroupMembers);
    return;
  }

  const filtered = state.currentAdGroupMembers.filter(m =>
    (m.displayName && m.displayName.toLowerCase().includes(query)) ||
    (m.samAccountName && m.samAccountName.toLowerCase().includes(query)) ||
    (m.title && m.title.toLowerCase().includes(query)) ||
    (m.department && m.department.toLowerCase().includes(query)) ||
    (m.email && m.email.toLowerCase().includes(query))
  );

  renderAdMembers(filtered);
});

// Modal 2: Export AD Group Members to Excel
const btnExportAdMembersExcel = document.getElementById('btnExportAdMembersExcel');
if (btnExportAdMembersExcel) {
  btnExportAdMembersExcel.addEventListener('click', async () => {
    if (!state.currentAdGroupName || !state.currentAdGroupMembers || state.currentAdGroupMembers.length === 0) {
      showToast('Нет участников для экспорта', 'error');
      return;
    }

    try {
      const res = await adminFetch('/api/export/adgroup/excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          groupName: state.currentAdGroupName,
          description: state.currentAdGroupDesc || '',
          members: state.currentAdGroupMembers
        })
      });

      if (res.ok) {
        const blob = await res.blob();
        downloadBlob(blob, `AD_Group_${state.currentAdGroupName}_${formatDate(new Date())}.xls`);
        showToast(`Участники группы ${state.currentAdGroupName} (${state.currentAdGroupMembers.length}) выгружены в Excel`, 'success');
      } else {
        showToast('Ошибка формирования Excel-файла участников группы AD', 'error');
      }
    } catch (err) {
      showToast(`Ошибка экспорта: ${err.message}`, 'error');
    }
  });
}

adModalClose.addEventListener('click', () => { adGroupModal.style.display = 'none'; });

// Open Details Modal & Trigger DBMS Deep Inspection
let detailsRequest;
let recentEventsRequest;
let recentEventsLoaded = false;
const recentEventsStatus = document.getElementById('recentEventsStatus');
const recentEventsTable = document.getElementById('recentEventsTable');
const recentEventsRows = document.getElementById('recentEventsRows');
const recentEventsLogin = document.getElementById('recentEventsLogin');
window.openDetails = async function(environment, cluster, name, tab = 'tabDbms') {
  const item = state.items.find(i => i.environment === environment && i.cluster === cluster && i.name === name);
  if (!item) return;
  const request = Symbol();
  detailsRequest = request;
  resetRecentEvents();
  state.selectedItem = item;
  state.currentDetails = null;

  modalTitle.textContent = `${item.name} (${item.environment})`;
  modalSubtitle.textContent = `Кластер: ${item.cluster} | СУБД: ${sqlServerTitle(item)} [${item.sqlDbName}]`;

  // Render Tab 3: Cluster
  clusterInfoGrid.innerHTML = `
    <div class="info-label">Имя базы:</div><div class="info-value"><strong>${escapeHtml(item.name)}</strong></div>
    <div class="info-label">Описание:</div><div class="info-value">${escapeHtml(item.description || '—')}</div>
    <div class="info-label">Путь к базе:</div><div class="info-value connection-value">${item.connectionPath ? `<code>${escapeHtml(item.connectionPath)}</code>` : escapeHtml(item.connectionPathStatus || '—')}</div>
    <div class="info-label">Публикации:</div><div class="info-value">${renderWebPublications(item.webPublications)}</div>
    <div class="info-label">UUID базы в кластере:</div><div class="info-value"><code>${escapeHtml(item.uuid || '—')}</code></div>
    <div class="info-label">Кластер 1С:</div><div class="info-value"><code>${escapeHtml(item.cluster)}</code></div>
    <div class="info-label">IP адрес сервера:</div><div class="info-value">${escapeHtml(item.serverIP)}</div>
    <div class="info-label">UUID кластера:</div><div class="info-value"><code>${escapeHtml(item.clusterUUID || '—')}</code></div>
    <div class="info-label">Версия платформы:</div><div class="info-value"><span class="badge badge-neutral">${escapeHtml(item.platform)}</span></div>
    <div class="info-label">Служба 1С:</div><div class="info-value">${escapeHtml(item.serviceName)}</div>
    <div class="info-label">Пользователь службы:</div><div class="info-value">${escapeHtml(item.serviceUser)}</div>
    <div class="info-label">Каталог кластера (-d):</div><div class="info-value"><code>${escapeHtml(item.clusterPath)}</code></div>
  `;

  // Render Tab 4: Infrastructure & Access
  const raGroupBadge = item.raGroup && item.raGroup !== '—' && !item.raGroup.includes('не удалось')
    ? `<button type="button" class="badge badge-ok badge-clickable" data-ad-group="${escapeHtml(item.raGroup)}">${escapeHtml(item.raGroup)}</button>`
    : `<span class="badge badge-missing">Не назначена</span>`;

  const oneCGroupBadge = item.oneCGroup && item.oneCGroup !== '—' && !item.oneCGroup.includes('не удалось')
    ? `<button type="button" class="badge badge-ok badge-clickable" data-ad-group="${escapeHtml(item.oneCGroup)}">${escapeHtml(item.oneCGroup)}</button>`
    : `<span class="badge badge-neutral">Не назначена</span>`;

  infraInfoGrid.innerHTML = `
    <div class="info-label">Группа доступа (AD):</div><div class="info-value">${item.accessGroup && item.accessGroup !== 'Отсутствует'
      ? `<button type="button" class="badge badge-ok badge-clickable" data-ad-group="${escapeHtml(item.accessGroup)}">${escapeHtml(item.accessGroup)}</button>`
      : '<span class="badge badge-missing">Отсутствует</span>'}</div>
    <div class="info-label">RA-группа (RDP/RemoteApp):</div><div class="info-value">${raGroupBadge}</div>
    <div class="info-label">1C-группа платформы:</div><div class="info-value">${oneCGroupBadge}</div>
    <div class="info-label">Файл ярлыка v8i:</div><div class="info-value"><code>${escapeHtml(item.v8iFile || '—')}</code></div>
    <div class="info-label">Регистрация в Consul:</div><div class="info-value">${escapeHtml(item.consul)}</div>
  `;

  detailsModal.style.display = 'flex';
  switchTab(tab);

  dbmsLoadingState.style.display = 'flex';
  dbmsLoadingState.innerHTML = `
    <span class="operation-track" aria-hidden="true"></span>
    <span>Выполняется глубокая инспекция сервера СУБД (файлы на диске, размеры, права)...</span>
  `;
  dbmsContentState.style.display = 'none';

  try {
    const res = await fetch(`/api/databases/details?environment=${encodeURIComponent(environment)}&cluster=${encodeURIComponent(cluster)}&name=${encodeURIComponent(name)}`);
    if (res.ok) {
      const details = await res.json();
      if (detailsRequest !== request) return;
      state.currentDetails = details;
      renderDbmsDetails(details);
    } else {
      const err = await res.json().catch(() => ({}));
      if (detailsRequest !== request) return;
      dbmsLoadingState.innerHTML = `<span style="color: var(--color-signal-orange);">${escapeHtml(err.message || err.error || 'Не удалось получить данные от сервера СУБД')}</span>`;
    }
  } catch (err) {
    if (detailsRequest !== request) return;
    dbmsLoadingState.innerHTML = `<span style="color: var(--color-signal-orange);">Ошибка опроса СУБД: ${escapeHtml(err.message)}</span>`;
  }
};

// Modal 1: Export Database Details to Excel
const btnExportDetailsExcel = document.getElementById('btnExportDetailsExcel');
if (btnExportDetailsExcel) {
  btnExportDetailsExcel.addEventListener('click', async () => {
    if (!state.selectedItem) return;
    try {
      const res = await fetch('/api/export/details/excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          database: state.selectedItem,
          dbmsDetails: state.currentDetails
        })
      });

      if (res.ok) {
        const blob = await res.blob();
        downloadBlob(blob, `1C_Details_${state.selectedItem.name}_${formatDate(new Date())}.xls`);
        showToast(`Сведения базы ${state.selectedItem.name} выгружены в Excel`, 'success');
      } else {
        showToast('Ошибка формирования Excel-файла сведений', 'error');
      }
    } catch (err) {
      showToast(`Ошибка экспорта: ${err.message}`, 'error');
    }
  });
}

function renderDbmsDetails(details) {
  dbmsLoadingState.style.display = 'none';
  dbmsContentState.style.display = 'block';

  if (!details || details.error) {
    dbmsSummaryGrid.innerHTML = `<div style="grid-column: span 2; color: var(--color-signal-orange);">⚠️ ${escapeHtml(details?.error || 'Ошибка инспекции СУБД')}</div>`;
    dbmsFilesTableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--color-warm-granite);">Файлы недоступны</td></tr>`;
    dbmsUsersTableBody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--color-warm-granite);">Пользователи недоступны</td></tr>`;
    return;
  }

  const createdStr = details.createdDate ? new Date(details.createdDate).toLocaleString('ru-RU') : 'Неизвестно';
  const backupStr = details.lastBackupDate ? new Date(details.lastBackupDate).toLocaleString('ru-RU') : 'Нет сведений';

  dbmsSummaryGrid.innerHTML = `
    <div class="info-label">Сервер СУБД:</div><div class="info-value"><code>${escapeHtml(details.dbServer)}</code></div>
    <div class="info-label">Имя базы в СУБД:</div><div class="info-value"><strong style="font-size: 13px;">${escapeHtml(details.databaseName)}</strong></div>
    <div class="info-label">Тип СУБД:</div><div class="info-value"><span class="badge badge-neutral">${escapeHtml(details.dbmsType)}</span></div>
    <div class="info-label">Общий объем базы:</div><div class="info-value"><strong style="font-size: 15px; color: var(--color-bone);">${details.totalSizeGb} GB</strong> <span style="font-size: 11px; color: var(--color-pale-stone);">(${details.totalSizeMb} MB)</span></div>
    <div class="info-label">Владелец / Создатель:</div><div class="info-value">${escapeHtml(details.owner || '—')}</div>
    <div class="info-label">Дата создания:</div><div class="info-value">${createdStr}</div>
    <div class="info-label">Состояние базы:</div><div class="info-value"><span class="badge badge-ok">${escapeHtml(details.state || 'ONLINE')}</span></div>
    <div class="info-label">Модель восстановления:</div><div class="info-value">${escapeHtml(details.recoveryModel || '—')}</div>
    <div class="info-label">Колляция:</div><div class="info-value"><code>${escapeHtml(details.collation || '—')}</code></div>
    <div class="info-label">Последний бэкап:</div><div class="info-value">${backupStr}</div>
  `;

  if (details.files && details.files.length > 0) {
    let filesHtml = '';
    details.files.forEach(f => {
      filesHtml += `
        <tr>
          <td><strong style="color: var(--color-bone); font-weight: 500;">${escapeHtml(f.fileName)}</strong></td>
          <td><span class="badge badge-neutral">${escapeHtml(f.fileType)}</span></td>
          <td class="mono">${f.sizeMb}</td>
          <td><strong class="mono" style="color: var(--color-metric-green);">${f.sizeGb}</strong></td>
          <td><code>${escapeHtml(f.physicalPath)}</code></td>
        </tr>
      `;
    });
    dbmsFilesTableBody.innerHTML = filesHtml;
  } else {
    dbmsFilesTableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--color-warm-granite);">Файлы не найдены</td></tr>`;
  }

  if (details.permissions && details.permissions.length > 0) {
    let usersHtml = '';
    details.permissions.forEach(u => {
      usersHtml += `
        <tr>
          <td><strong style="color: var(--color-bone); font-weight: 500;">${escapeHtml(u.principalName)}</strong></td>
          <td><span class="badge badge-neutral">${escapeHtml(u.principalType)}</span></td>
          <td><span class="badge ${u.roleOrPermission === 'db_owner' ? 'badge-ok' : 'badge-neutral'}">${escapeHtml(u.roleOrPermission)}</span></td>
          <td class="mono">${escapeHtml(u.state)}</td>
        </tr>
      `;
    });
    dbmsUsersTableBody.innerHTML = usersHtml;
  } else {
    dbmsUsersTableBody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--color-warm-granite);">Нет сведений о пользователях базы данных</td></tr>`;
  }
}

function switchTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-pane').forEach(pane => {
    pane.classList.toggle('active', pane.id === tabId);
  });
  if (tabId === 'tabEvents') loadRecentEvents();
}

function resetRecentEvents() {
  recentEventsRequest?.abort();
  recentEventsRequest = null;
  recentEventsLoaded = false;
  recentEventsTable.hidden = true;
  recentEventsLogin.hidden = true;
  recentEventsStatus.textContent = '';
  recentEventsRows.replaceChildren();
}

async function loadRecentEvents() {
  const key = state.selectedItem?.uniqueKey;
  if (!key || recentEventsLoaded || recentEventsRequest) return;

  const request = new AbortController();
  recentEventsRequest = request;
  recentEventsStatus.textContent = 'Читаем журнал регистрации…';
  recentEventsLogin.hidden = true;
  try {
    const response = await fetchWithin('/api/databases/events?' + new URLSearchParams({ key }),
      { cache: 'no-store', signal: request.signal }, 125000);
    if (request.signal.aborted) return;
    if (response.status === 401 || response.status === 403) {
      recentEventsStatus.textContent = 'Для просмотра журнала войдите через Active Directory.';
      recentEventsLogin.hidden = false;
      return;
    }
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (request.signal.aborted) return;

    const messages = {
      ok: `Период журнала — последние ${result.lookbackHours} ч.`,
      partial: 'Журнал прочитан частично.',
      empty: `За последние ${result.lookbackHours} ч. подходящих событий нет.`,
      sourceNotConfigured: 'Для кластера не настроен источник журнала.',
      journalNotFound: 'Каталог журнала регистрации этой базы не найден.',
      accessDenied: 'Учётной записи веб-приложения отказано в доступе к журналу.',
      exportFailed: 'ibcmd не смог прочитать журнал. Подробности записаны в журнал веб-приложения.',
      toolUnavailable: 'На сервере приложения недоступна утилита ibcmd.',
      timeout: 'Истекло время чтения журнала.'
    };
    recentEventsStatus.textContent = messages[result.status] || 'Журнал регистрации недоступен.';
    if (result.diagnostic) recentEventsStatus.textContent += ' ' + result.diagnostic;
    if (result.collectedAt) {
      const collectedAt = new Date(result.collectedAt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
      recentEventsStatus.textContent += ` Опрос журнала ${collectedAt} МСК.`;
    }
    for (const entry of result.events) {
      const row = recentEventsRows.insertRow();
      const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/.exec(entry.date);
      const date = parts ? `${parts[3]}.${parts[2]}.${parts[1]} ${parts[4]}` : entry.date;
      for (const value of [date, entry.kind === 'login' ? 'Вход' : 'Обмен', entry.event,
        entry.user, entry.application, entry.computer]) {
        row.insertCell().textContent = value || '—';
      }
    }
    recentEventsTable.hidden = result.events.length === 0;
    recentEventsLoaded = ['ok', 'empty', 'sourceNotConfigured'].includes(result.status);
  } catch {
    if (!request.signal.aborted) recentEventsStatus.textContent = 'Не удалось прочитать журнал регистрации.';
  } finally {
    if (recentEventsRequest === request) recentEventsRequest = null;
  }
}

recentEventsLogin.addEventListener('click', () => {
  requestAdminAccess('Просмотр журнала регистрации 1С', loadRecentEvents, recentEventsLogin);
});

function closeDatabaseDetails() {
  detailsModal.style.display = 'none';
  resetRecentEvents();
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

modalClose.addEventListener('click', closeDatabaseDetails);

// Scan confirmation modal elements
const scanConfirmModal = document.getElementById('scanConfirmModal');
const scanConfirmClose = document.getElementById('scanConfirmClose');
const btnCancelScanConfirm = document.getElementById('btnCancelScanConfirm');
const btnProceedScanConfirm = document.getElementById('btnProceedScanConfirm');

// Trigger Manual Rescan with Confirmation Dialog
btnScan.addEventListener('click', (e) => {
  e.preventDefault();
  if (scanConfirmModal) {
    scanConfirmModal.classList.add('open');
    scanConfirmModal.style.display = 'flex';
  } else {
    requestAdminAccess('Запуск ручного опроса', executeDatabaseScan, btnScan);
  }
});

if (scanConfirmClose) {
  scanConfirmClose.addEventListener('click', () => {
    scanConfirmModal.classList.remove('open');
    scanConfirmModal.style.display = 'none';
  });
}
if (btnCancelScanConfirm) {
  btnCancelScanConfirm.addEventListener('click', () => {
    scanConfirmModal.classList.remove('open');
    scanConfirmModal.style.display = 'none';
  });
}
if (btnProceedScanConfirm) {
  btnProceedScanConfirm.addEventListener('click', async () => {
    scanConfirmModal.classList.remove('open');
    scanConfirmModal.style.display = 'none';
    await requestAdminAccess('Запуск ручного опроса', executeDatabaseScan, btnScan);
  });
}

const discoveryStatus = document.getElementById('discoveryStatus');
const discoveryTitle = document.getElementById('discoveryTitle');
const discoveryDetail = document.getElementById('discoveryDetail');
const discoveryElapsed = document.getElementById('discoveryElapsed');
const discoveryProgress = document.getElementById('discoveryProgress');
const lastScanMetric = document.getElementById('metricLastScan');
const scanButtonLabel = btnScan.innerHTML;
const discoveryStages = [
  ['clusters', 'Проверяем доступность кластеров'],
  ['directory', 'Загружаем группы доступа из Active Directory'],
  ['databases', 'Собираем списки баз и сведения о кластерах'],
  ['enrichment', 'Уточняем серверы СУБД и публикации IIS'],
  ['saving', 'Сохраняем каталог']
];
discoveryProgress.max = discoveryStages.length;
let scanStatus = null;
let scanStarting = false;
let scanRequestedAt;
let awaitingScanCompletion = false;
let scanBaseline = null;
let scanStatusPending = false;
let statsPending = false;
const statsError = document.getElementById("statsError");

function formatOperationTime(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  if (hours) return `${hours} ч ${minutes} мин ${remainder} с`;
  if (minutes) return `${minutes} мин ${remainder} с`;
  return `${remainder} с`;
}

function estimateCompletion(status, sampleAt) {
  const elapsed = sampleAt - Date.parse(status.startedAt);
  const { processed, total } = status;
  if (!Number.isFinite(elapsed) || processed < Math.min(3, total - 1) || processed >= total || elapsed < 5000) return NaN;
  return sampleAt + elapsed * (total - processed) / processed;
}

function renderOperationTime(target, started, ended, remaining, fallback, now) {
  if (!Number.isFinite(started)) return;
  const elapsed = Math.max(0, Math.floor(((ended ?? now) - started) / 1000));
  let text = `Прошло ${formatOperationTime(elapsed)}`;
  if (ended == null) {
    const seconds = (remaining - now) / 1000;
    const step = seconds >= 60 ? 60 : 5;
    const estimate = seconds > 0 ? `≈ ${formatOperationTime(Math.ceil(seconds / step) * step)}` : `— ${fallback}`;
    text += ` · Осталось ${estimate}`;
  }
  if (target.textContent !== text) target.textContent = text;
}

function updateOperationTimes() {
  const now = Date.now();
  if (!discoveryStatus.hidden) {
    const waiting = scanStarting && !scanStatus?.isScanning;
    const started = waiting ? scanRequestedAt : Date.parse(scanStatus?.startedAt);
    const ended = waiting || scanStatus?.isScanning ? undefined : Date.parse(scanStatus?.finishedAt);
    renderOperationTime(discoveryElapsed, started, ended, NaN, 'неизвестно', now);
  }
  if (!journalRefreshStatus.hidden && scanStatus?.eventRefresh) {
    const job = scanStatus.eventRefresh;
    const ended = job.isRunning ? undefined : Date.parse(job.finishedAt);
    const fallback = job.processed < job.total ? 'уточняем' : 'неизвестно';
    renderOperationTime(journalRefreshElapsed, Date.parse(job.startedAt), ended, journalRefreshDeadline, fallback, now);
  }
  if (!eventExportStatus.hidden) {
    renderOperationTime(eventExportElapsed, eventExportStartedAt, eventExportFinishedAt,
      eventExportDeadline, eventExportCanEstimate ? 'уточняем' : 'неизвестно', now);
  }
}

function updateDiscoveryStatus() {
  const running = scanStarting || Boolean(scanStatus?.isScanning);
  const error = running ? null : scanStatus?.error;
  const finished = !running && Boolean(scanStatus?.finishedAt);
  const initialized = Boolean(state.lastScanTime || finished);

  const stage = scanStatus?.isScanning ? discoveryStages.findIndex(([key]) => key === scanStatus.stage) : -1;
  const stageLabel = stage < 0 ? 'Запускаем сбор сведений'
    : `Этап ${stage + 1} из ${discoveryStages.length} · ${discoveryStages[stage][1]}`;
  if (running) {
    if (discoveryStatus.dataset.state !== 'running') setOperationStatus(discoveryStatus, 'running');
    if (discoveryTitle.textContent !== 'Обновляем базы') discoveryTitle.textContent = 'Обновляем базы';
    if (discoveryDetail.textContent !== stageLabel) discoveryDetail.textContent = stageLabel;
  }
  updateOperationTimes();

  discoveryProgress.hidden = !running;
  if (running && stage < 0) {
    discoveryProgress.removeAttribute('value');
  } else if (running) {
    // A stage counts as complete only after the service moves on to the next one.
    discoveryProgress.value = stage;
  }

  if (btnScan.disabled !== running) {
    btnScan.disabled = running;
    btnScan.innerHTML = running ? 'Опрос идёт…' : scanButtonLabel;
  }
  liveStatusPulse.classList.toggle('pulse-orange', running || !initialized || Boolean(error) || !statsError.hidden);
  lastScanMetric.textContent = running ? 'Идёт обновление'
    : error ? 'Ошибка последнего опроса'
    : finished ? 'Каталог обновлён'
    : initialized ? 'Данные из кэша'
    : 'Ожидаем первый опрос';
}

const journalRefreshStatus = document.getElementById('journalRefreshStatus');
const journalRefreshTitle = document.getElementById('journalRefreshTitle');
const journalRefreshDetail = document.getElementById('journalRefreshDetail');
const journalRefreshElapsed = document.getElementById('journalRefreshElapsed');
let journalRefreshDeadline;
const journalRefreshProgress = document.getElementById('journalRefreshProgress');

function updateJournalRefresh(job, previous) {
  if (!job) return;
  if (job.id !== previous?.eventRefresh?.id || job.processed !== previous?.eventRefresh?.processed) {
    journalRefreshDeadline = estimateCompletion(job, Date.parse(job.updatedAt));
  }
  if (job.isRunning) {
    if (journalRefreshStatus.dataset.state !== 'running') {
      journalRefreshTitle.textContent = 'Обновляем журналы 1С';
      setOperationStatus(journalRefreshStatus, 'running');
    }
    const detail = `Обработано ${job.processed} из ${job.total}`;
    if (journalRefreshDetail.textContent !== detail) journalRefreshDetail.textContent = detail;
    journalRefreshProgress.max = job.total;
    journalRefreshProgress.value = job.processed;
    journalRefreshProgress.hidden = false;
  } else if (previous && (previous.eventRefresh?.isRunning || previous.eventRefresh?.id !== job.id)) {
    const unavailable = job.total - job.complete - job.partial;
    journalRefreshTitle.textContent = 'Обновление журналов завершено';
    journalRefreshDetail.textContent = [
      `Прочитано ${job.complete} из ${job.total}`,
      job.partial ? `частично: ${job.partial}` : '',
      unavailable ? `недоступно: ${unavailable}` : ''
    ].filter(Boolean).join(' · ');
    journalRefreshProgress.hidden = true;
    setOperationStatus(journalRefreshStatus, unavailable || job.partial ? 'warning' : 'success');
  }
}

async function loadScanStatus() {
  if (scanStatusPending) return;
  scanStatusPending = true;
  try {
    const response = await fetchWithin('/api/sync/status', { cache: 'no-store' });
    if (!response.ok) return;
    const previous = scanStatus;
    scanStatus = await response.json();
    updateJournalRefresh(scanStatus.eventRefresh, previous);
    const completed = !scanStatus.isScanning && scanStatus.finishedAt &&
      (previous?.isScanning || (awaitingScanCompletion && scanStatus.finishedAt !== scanBaseline));
    if (completed) {
      awaitingScanCompletion = false;
      discoveryTitle.textContent = scanStatus.error ? 'Ошибка обновления баз' : 'Каталог баз обновлён';
      discoveryDetail.textContent = scanStatus.error || '';
      setOperationStatus(discoveryStatus, scanStatus.error ? 'error' : 'success');
    } else if (!scanStatus.isScanning && !scanStarting && discoveryStatus.dataset.state === 'running') {
      setOperationStatus(discoveryStatus, '');
    }
    updateDiscoveryStatus();
    if (completed && !hasActiveTextSelection()) {
      await loadStats();
      if (scanStatus.error && !state.lastScanTime && ['databases', 'files'].includes(state.activeView)) loadCurrentView();
    }
  } catch {
    // A transient connection error must not report that the scan has finished.
  } finally {
    scanStatusPending = false;
  }
}

async function executeDatabaseScan() {
  if (scanStarting || scanStatus?.isScanning) return;
  scanStarting = true;
  scanRequestedAt = Date.now();
  scanBaseline = scanStatus?.finishedAt;
  updateDiscoveryStatus();
  try {
    const response = await adminFetch('/api/sync/scan', { method: 'POST' });
    if (response.status === 401) return;
    if (!response.ok && response.status !== 409) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || 'Не удалось запустить опрос кластеров.');
    }
    awaitingScanCompletion = true;
    if (response.status === 409) showToast('Опрос уже выполняется.', 'info');
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    scanStarting = false;
    if (!awaitingScanCompletion && !scanStatus?.isScanning) setOperationStatus(discoveryStatus, '');
    await loadScanStatus();
    updateDiscoveryStatus();
  }
}


// Event Listeners for Tab 1 Filters (Databases)
let searchTimeout;
searchInput.addEventListener('input', (e) => {
  state.search = e.target.value;
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    state.page = 1;
    loadDatabases();
  }, 250);
});

envSelect.addEventListener('change', (e) => {
  state.environment = e.target.value;
  state.page = 1;
  loadDatabases();
});







pageSizeSelect.addEventListener('change', (e) => {
  state.pageSize = e.target.value === 'ALL' ? 100000 : parseInt(e.target.value);
  state.page = 1;
  loadDatabases();
});

// Event Listeners for Tab 2 Filters (Files)
let filesSearchTimeout;
filesSearchInput.addEventListener('input', (e) => {
  clearTimeout(filesSearchTimeout);
  filesSearchTimeout = setTimeout(() => {
    state.filesSearch = e.target.value;
    state.filesPage = 1;
    loadFiles();
  }, 250);
});



filesEnvSelect.addEventListener('change', (e) => {
  state.filesEnvironment = e.target.value;
  state.filesPage = 1;
  loadFiles();
});





filesPageSizeSelect.addEventListener('change', (e) => {
  state.filesPageSize = e.target.value === 'ALL' ? 100000 : parseInt(e.target.value);
  state.filesPage = 1;
  loadFiles();
});

// Pagination Navigation
btnPrevPage.addEventListener('click', () => {
  if (state.activeView === 'databases') {
    if (state.page > 1) {
      state.page--;
      loadDatabases();
    }
  } else {
    if (state.filesPage > 1) {
      state.filesPage--;
      loadFiles();
    }
  }
});

btnNextPage.addEventListener('click', () => {
  if (state.activeView === 'databases') {
    if (state.page < state.totalPages) {
      state.page++;
      loadDatabases();
    }
  } else {
    if (state.filesPage < state.filesTotalPages) {
      state.filesPage++;
      loadFiles();
    }
  }
});

function escapeHtml(text) {
  if (text == null) return '';
  // Quotes are escaped too: the result is also inserted into title="..." / data-*="..." attributes
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

document.querySelectorAll('th[data-sort]').forEach(header => {
  const button = document.createElement('button');
  const label = document.createElement('span');
  const icon = header.querySelector('.sort-icon');
  button.type = 'button';
  button.className = 'sort-header-button';
  label.className = 'sort-header-label';
  if (icon) {
    icon.remove();
    icon.setAttribute('aria-hidden', 'true');
  }
  label.textContent = header.textContent.trim();
  button.append(label);
  if (icon) button.append(icon);
  header.replaceChildren(button);
});

document.addEventListener('click', event => {
  const group = event.target.closest('button[data-ad-group]');
  if (group) {
    requestAdminAccess('Просмотр группы Active Directory', () => window.openAdGroup(group.dataset.adGroup), group);
    return;
  }
  const details = event.target.closest('button[data-details-index]');
  if (!details) return;
  const item = state.items[Number(details.dataset.detailsIndex)];
  if (item) window.openDetails(item.environment, item.cluster, item.name, details.dataset.detailsTab);
});

const modalStack = [];
const focusableSelector = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';
const modalObserver = new MutationObserver(records => {
  const dialogs = new Set(records.map(record => record.target));
  for (const dialog of dialogs) {
    const index = modalStack.findIndex(entry => entry.dialog === dialog);
    const isOpen = getComputedStyle(dialog).display !== 'none';
    if (isOpen && index === -1) {
      modalStack.push({ dialog, trigger: document.activeElement });
      dialog.style.zIndex = String(1000 + modalStack.length);
      dialog.focus({ preventScroll: true });
    } else if (!isOpen && index !== -1) {
      const wasTop = index === modalStack.length - 1;
      const [{ trigger }] = modalStack.splice(index, 1);
      if (wasTop && trigger?.getClientRects().length) trigger.focus({ preventScroll: true });
    }
  }
});

function enableModalResize(dialog, content) {
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'modal-resize-handle';
  handle.setAttribute('aria-label', 'Изменить размер окна клавишами со стрелками');
  handle.title = 'Перетащите угол или используйте клавиши со стрелками';
  content.append(handle);

  let drag;
  const setSize = (width, height) => {
    const style = getComputedStyle(dialog);
    const availableWidth = dialog.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const availableHeight = dialog.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    content.style.width = Math.max(0, Math.min(width, availableWidth)) + 'px';
    content.style.height = Math.max(0, Math.min(height, availableHeight)) + 'px';
  };

  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    const { width, height } = content.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, width, height };
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  handle.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    // The dialog stays centered, so the corner moves by half the size change.
    setSize(drag.width + 2 * (event.clientX - drag.x), drag.height + 2 * (event.clientY - drag.y));
  });
  handle.addEventListener('lostpointercapture', event => {
    if (drag?.id === event.pointerId) drag = undefined;
  });

  handle.addEventListener('keydown', event => {
    const step = 24;
    const offsets = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step]
    };
    if (!Object.hasOwn(offsets, event.key)) return;
    event.preventDefault();
    const [dx, dy] = offsets[event.key];
    const { width, height } = content.getBoundingClientRect();
    setSize(width + dx, height + dy);
  });
}

document.querySelectorAll('.modal-overlay').forEach(dialog => {
  modalObserver.observe(dialog, { attributes: true, attributeFilter: ['style', 'class'] });

  let backdropPointer;
  let backdropClick = false;
  dialog.addEventListener('pointerdown', event => {
    backdropClick = false;
    backdropPointer = event.target === dialog && event.button === 0 ? event.pointerId : undefined;
  });
  dialog.addEventListener('pointerup', event => {
    backdropClick = event.pointerId === backdropPointer &&
      document.elementFromPoint(event.clientX, event.clientY) === dialog;
    backdropPointer = undefined;
  });
  dialog.addEventListener('pointercancel', () => {
    backdropPointer = undefined;
    backdropClick = false;
  });
  dialog.addEventListener('click', event => {
    const dismiss = event.target === dialog && backdropClick;
    backdropClick = false;
    if (dismiss) dialog.querySelector('[data-dialog-close]')?.click();
  });

  const content = dialog.querySelector('.modal-content-resizable');
  if (content) enableModalResize(dialog, content);
});

document.addEventListener('keydown', event => {
  const activeDialog = modalStack.at(-1)?.dialog;
  if (!activeDialog || document.getElementById('adminLoginDialog').open) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopImmediatePropagation();
    activeDialog.querySelector('[data-dialog-close]')?.click();
  }
  if (event.key !== 'Tab') return;
  const focusable = [...activeDialog.querySelectorAll(focusableSelector)]
    .filter(element => element.getClientRects().length && getComputedStyle(element).visibility === 'visible');
  const target = event.shiftKey ? focusable.at(-1) : focusable[0];
  const boundary = event.shiftKey ? focusable[0] : focusable.at(-1);
  if (document.activeElement === boundary || document.activeElement === activeDialog ||
      !activeDialog.contains(document.activeElement)) {
    event.preventDefault();
    (target || activeDialog).focus();
  }
}, true);

// Initial Load & Auto-Refresh
document.addEventListener('DOMContentLoaded', () => {
  loadConfig();
  updateDiscoveryStatus();
  loadScanStatus();
  loadStats();
  loadFilters();
  loadDatabases();
  setInterval(updateOperationTimes, 1000);

  ['mainDatabasesTable', 'filesDatabasesTable', 'servicesTable', 'restoreTable', 'scheduleTable', 'auditTable', 'clusterHealthTable', 'clusterLogsTable'].forEach(id => {
    const el = document.getElementById(id);
    if (el) makeTableResizable(el);
  });

  function refreshVisibleView() {
    if (document.hidden) return;
    loadScanStatus();
    if (hasActiveTextSelection()) return;
    loadStats();
    if (state.activeView === 'files' && !filesSizesStatus.hidden && !fileRequest &&
        filesSearchInput.value === state.filesSearch) loadFiles(true);
    if (state.activeView === 'audit' && document.activeElement !== auditSearchInput &&
        !auditTableBody.contains(document.activeElement)) loadAuditLogs(true);
  }
  setInterval(refreshVisibleView, 3000);
  document.addEventListener('visibilitychange', refreshVisibleView);
  document.documentElement.dataset.appReady = 'true';
  delete document.documentElement.dataset.appBootFailed;
});


// ==========================================
// Cluster Health & Diagnostics Modal Controller
// ==========================================
const btnOpenClusterHealth = document.getElementById('btnOpenClusterHealth');
const metricCardClusters = document.getElementById('metricCardClusters');
const clusterHealthModal = document.getElementById('clusterHealthModal');
const clusterHealthClose = document.getElementById('clusterHealthClose');
const clusterHealthTableBody = document.getElementById('clusterHealthTableBody');
const clusterHealthSearch = document.getElementById('clusterHealthSearch');
const btnRefreshClusterHealth = document.getElementById('btnRefreshClusterHealth');
const clusterHealthStatus = document.getElementById('clusterHealthStatus');
const clusterHealthStatusText = document.getElementById('clusterHealthStatusText');
const btnExportClusterHealthExcel = document.getElementById('btnExportClusterHealthExcel');
const chTabAll = document.getElementById('chTabAll');
const chTabOnline = document.getElementById('chTabOnline');
const chTabEmpty = document.getElementById('chTabEmpty');
const chTabOffline = document.getElementById('chTabOffline');
const clusterHealthTotalBadge = document.getElementById('clusterHealthTotalBadge');
const chCountAll = document.getElementById('chCountAll');
const chCountOnline = document.getElementById('chCountOnline');
const chCountEmpty = document.getElementById('chCountEmpty');
const chCountOffline = document.getElementById('chCountOffline');

let clusterHealthData = [];
let clusterLogsData = [];
let clusterHealthFilter = 'all';
let clusterHealthSortBy = 'environment';
let clusterHealthSortDir = 'asc';
let clusterLogsSortBy = 'timestamp';
let clusterLogsSortDir = 'desc';

if (btnOpenClusterHealth) {
  btnOpenClusterHealth.addEventListener('click', () => {
    openClusterHealthModal();
  });
}

if (metricCardClusters) {
  metricCardClusters.addEventListener('click', () => {
    openClusterHealthModal();
  });
}

if (clusterHealthClose) {
  clusterHealthClose.addEventListener('click', () => {
    const modal = document.getElementById('clusterHealthModal');
    if (modal) modal.style.display = 'none';
  });
}


if (btnRefreshClusterHealth) {
  btnRefreshClusterHealth.addEventListener('click', () => {
    loadClusterHealth();
  });
}

if (clusterHealthSearch) {
  clusterHealthSearch.addEventListener('input', () => {
    if (clusterHealthFilter === 'logs') {
      renderClusterLogsTable();
    } else {
      renderClusterHealthTable();
    }
  });
}

document.querySelectorAll('.ch-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.ch-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    clusterHealthFilter = tab.dataset.filter || 'all';

    const chTable = document.getElementById('clusterHealthTable');
    const logsTable = document.getElementById('clusterLogsTable');

    if (clusterHealthFilter === 'logs') {
      if (chTable) chTable.style.display = 'none';
      if (logsTable) {
        logsTable.style.display = 'table';
        makeTableResizable(logsTable);
      }
      renderClusterLogsTable();
    } else {
      if (chTable) {
        chTable.style.display = 'table';
        makeTableResizable(chTable);
      }
      if (logsTable) logsTable.style.display = 'none';
      renderClusterHealthTable();
    }
  });
});

async function openClusterHealthModal() {
  const modal = document.getElementById('clusterHealthModal');
  if (!modal) return;
  modal.style.display = 'flex';
  makeTableResizable(document.getElementById('clusterHealthTable'));
  makeTableResizable(document.getElementById('clusterLogsTable'));
  await loadClusterHealth();
}

let clusterHealthRequest;
async function loadClusterHealth() {
  const tbody = document.getElementById('clusterHealthTableBody');
  const logsBody = document.getElementById('clusterLogsTableBody');
  if (!tbody || clusterHealthRequest) return;
  clusterHealthRequest = true;
  clusterHealthStatus.hidden = false;
  clusterHealthStatusText.textContent = clusterHealthData.length ? 'Обновляем диагностику кластеров' : 'Загружаем диагностику кластеров';
  if (!clusterHealthData.length) tbody.replaceChildren();
  if (!clusterLogsData.length) logsBody?.replaceChildren();
  btnRefreshClusterHealth.disabled = true;

  try {
    const res = await fetchWithin('/api/databases/clusters/health');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    clusterHealthData = data.clusters || [];
    clusterLogsData = data.logs || [];

    const btnCount = document.getElementById('btnClusterHealthCount');
    if (btnCount && data.total) {
      btnCount.textContent = `(${data.total})`;
    }

    const badge = document.getElementById('clusterHealthTotalBadge');
    if (badge) badge.textContent = `${data.total} кластеров`;

    const cAll = document.getElementById('chCountAll');
    if (cAll) cAll.textContent = data.total || 0;

    const cOnline = document.getElementById('chCountOnline');
    if (cOnline) cOnline.textContent = data.online || 0;

    const cEmpty = document.getElementById('chCountEmpty');
    if (cEmpty) cEmpty.textContent = data.empty || 0;

    const cOffline = document.getElementById('chCountOffline');
    if (cOffline) cOffline.textContent = (data.offline || 0) + (data.errors || 0);

    const cLogs = document.getElementById('chCountLogs');
    if (cLogs) cLogs.textContent = clusterLogsData.length || 0;

    if (clusterHealthFilter === 'logs') {
      renderClusterLogsTable();
    } else {
      renderClusterHealthTable();
    }
  } catch (err) {
    const detail = err.name === 'TimeoutError' ? 'Сервер не ответил за 12 секунд.' : 'Проверьте соединение с сервером.';
    if (clusterHealthData.length) showToast(`${detail} Показаны предыдущие данные.`, 'warning');
    else renderTableState(tbody, 8, 'Диагностика кластеров недоступна', { detail, retry: loadClusterHealth });
    if (!clusterLogsData.length && logsBody)
      renderTableState(logsBody, 7, 'Журнал опроса недоступен', { detail, retry: loadClusterHealth });
  } finally {
    clusterHealthRequest = false;
    clusterHealthStatus.hidden = true;
    clusterHealthStatusText.textContent = '';
    btnRefreshClusterHealth.disabled = false;
  }
}

function updateClusterHealthSortHeaders() {
  document.querySelectorAll('th.sortable-cluster-health').forEach(th => {
    const field = th.dataset.sort;
    const icon = th.querySelector('.sort-icon');
    if (field === clusterHealthSortBy) {
      th.classList.add('sorted');
      th.setAttribute('aria-sort', clusterHealthSortDir === 'asc' ? 'ascending' : 'descending');
      if (icon) icon.textContent = clusterHealthSortDir === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('sorted');
      th.removeAttribute('aria-sort');
      if (icon) icon.textContent = '⇅';
    }
  });
}

function updateClusterLogsSortHeaders() {
  document.querySelectorAll('th.sortable-cluster-logs').forEach(th => {
    const field = th.dataset.sort;
    const icon = th.querySelector('.sort-icon');
    if (field === clusterLogsSortBy) {
      th.classList.add('sorted');
      th.setAttribute('aria-sort', clusterLogsSortDir === 'asc' ? 'ascending' : 'descending');
      if (icon) icon.textContent = clusterLogsSortDir === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('sorted');
      th.removeAttribute('aria-sort');
      if (icon) icon.textContent = '⇅';
    }
  });
}

function renderClusterHealthTable() {
  const tbody = document.getElementById('clusterHealthTableBody');
  if (!tbody) return;
  const search = (clusterHealthSearch ? clusterHealthSearch.value : '').trim().toLowerCase();

  let filtered = clusterHealthData.filter(item => {
    if (clusterHealthFilter === 'online' && item.status !== 'Online') return false;
    if (clusterHealthFilter === 'empty' && item.status !== 'Empty') return false;
    if (clusterHealthFilter === 'offline' && item.status !== 'Offline' && item.status !== 'Error' && item.status !== 'AuthError') return false;

    if (search) {
      const match = (item.server && item.server.toLowerCase().includes(search)) ||
                    (item.rasAddress && item.rasAddress.toLowerCase().includes(search)) ||
                    (item.platformVersion && item.platformVersion.toLowerCase().includes(search)) ||
                    (item.errorMessage && item.errorMessage.toLowerCase().includes(search)) ||
                    (item.cimStatus && item.cimStatus.toLowerCase().includes(search));
      if (!match) return false;
    }
    return true;
  });

  updateClusterHealthSortHeaders();

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align: center; padding: 30px; color: var(--color-warm-granite);">
          Кластеры по выбранным критериям не найдены
        </td>
      </tr>
    `;
    return;
  }

  filtered.sort((a, b) => {
    let valA = a[clusterHealthSortBy] ?? '';
    let valB = b[clusterHealthSortBy] ?? '';

    if (clusterHealthSortBy === 'environment') {
      const order = { 'PROD': 1, 'DEV': 2 };
      valA = order[valA] ?? 99;
      valB = order[valB] ?? 99;
      if (valA !== valB) return clusterHealthSortDir === 'asc' ? valA - valB : valB - valA;
      return naturalOrder.compare(a.server || '', b.server || '');
    }

    if (clusterHealthSortBy === 'status') {
      const order = { 'Online': 1, 'Empty': 2, 'AuthError': 3, 'Offline': 4, 'Error': 5 };
      valA = order[valA] ?? 99;
      valB = order[valB] ?? 99;
      if (valA !== valB) return clusterHealthSortDir === 'asc' ? valA - valB : valB - valA;
      return naturalOrder.compare(a.server || '', b.server || '');
    }

    valA = String(valA).toLowerCase();
    valB = String(valB).toLowerCase();
    const cmp = naturalOrder.compare(valA, valB);
    return clusterHealthSortDir === 'asc' ? cmp : -cmp;
  });

  let html = '';
  filtered.forEach((c, idx) => {
    let statusBadge = '';
    let diagHtml = '';

    if (c.status === 'Online') {
      statusBadge = `<span class="status-text-running">Онлайн</span>`;
      diagHtml = `<span style="color: var(--color-pale-stone);">ОК. Баз 1С на кластере: ${c.databasesCount}</span>`;
    } else if (c.status === 'Empty') {
      statusBadge = `<span class="status-text-running">Онлайн</span> <span style="color: var(--color-warm-granite);">(без баз)</span>`;
      diagHtml = `<span style="color: var(--color-warm-granite);">ОК. Баз 1С на кластере: 0</span>`;
    } else if (c.status === 'AuthError') {
      statusBadge = `<span class="status-text-stopped">Доступ</span>`;
      diagHtml = `<span style="color: var(--color-warm-granite);">${escapeHtml(c.errorMessage || 'Ошибка аутентификации')}</span>`;
    } else {
      statusBadge = `<span class="status-text-stopped">Недоступен</span>`;
      diagHtml = `<span style="color: var(--color-warm-granite);">${escapeHtml(c.errorMessage || 'Служба недоступна')}</span>`;
    }

    const envBadge = c.environment === 'PROD'
      ? `<span class="badge badge-prod">PROD</span>`
      : `<span class="badge badge-dev">DEV</span>`;

    const wmiHtml = c.cimStatus && c.cimStatus !== '—'
      ? `<span class="mono" style="color: var(--color-pale-stone); pointer-events: none;" title="${escapeHtml(c.cimStatus)}">${escapeHtml(c.cimStatus.replace(/^Служба:\s*/, ''))}</span>`
      : `<span style="color: var(--color-warm-granite);">—</span>`;

    const cleanRas = c.rasAddress && c.rasAddress !== '—' && !c.rasAddress.endsWith(':0') ? c.rasAddress : '—';

    html += `
      <tr>
        <td style="text-align: center; font-family: var(--font-geist-mono); color: var(--color-warm-granite);">${idx + 1}</td>
        <td style="text-align: center;">${envBadge}</td>
        <td style="font-family: var(--font-geist-mono); font-weight: 600; color: var(--color-bone);">
          ${escapeHtml(c.server)}
        </td>
        <td style="font-family: var(--font-geist-mono); color: var(--color-pale-stone);">
          ${escapeHtml(cleanRas)}
        </td>
        <td style="text-align: center; white-space: nowrap;">${statusBadge}</td>
        <td style="text-align: center; font-family: var(--font-geist-mono);">
          <span class="badge badge-neutral">${escapeHtml(c.platformVersion || '—')}</span>
        </td>
        <td>${wmiHtml}</td>
        <td>${diagHtml}</td>
      </tr>
    `;
  });

  tbody.innerHTML = html;
}

function renderClusterLogsTable() {
  const tbody = document.getElementById('clusterLogsTableBody');
  if (!tbody) return;

  updateClusterLogsSortHeaders();

  if (!clusterLogsData || clusterLogsData.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align: center; padding: 30px; color: var(--color-warm-granite);">
          Нет зафиксированных ошибок опроса кластеров
        </td>
      </tr>
    `;
    return;
  }

  const search = (clusterHealthSearch ? clusterHealthSearch.value : '').trim().toLowerCase();
  const filtered = clusterLogsData.filter(l => {
    if (!search) return true;
    return (l.server && l.server.toLowerCase().includes(search)) ||
           (l.host && l.host.toLowerCase().includes(search)) ||
           (l.stage && l.stage.toLowerCase().includes(search)) ||
           (l.level && l.level.toLowerCase().includes(search)) ||
           (l.message && l.message.toLowerCase().includes(search)) ||
           (l.details && l.details.toLowerCase().includes(search));
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align: center; padding: 30px; color: var(--color-warm-granite);">
          Ничего не найдено по запросу "${escapeHtml(search)}"
        </td>
      </tr>
    `;
    return;
  }

  filtered.sort((a, b) => {
    let valA = a[clusterLogsSortBy] ?? '';
    let valB = b[clusterLogsSortBy] ?? '';

    if (clusterLogsSortBy === 'timestamp') {
      const parseTs = (str) => {
        if (!str) return 0;
        const p = str.split(/[\s.:]+/);
        if (p.length >= 6) {
          return new Date(p[2], p[1] - 1, p[0], p[3], p[4], p[5]).getTime();
        }
        return new Date(str).getTime() || 0;
      };
      const tA = parseTs(valA);
      const tB = parseTs(valB);
      return clusterLogsSortDir === 'asc' ? tA - tB : tB - tA;
    }

    if (clusterLogsSortBy === 'environment') {
      const order = { 'PROD': 1, 'DEV': 2 };
      valA = order[valA] ?? 99;
      valB = order[valB] ?? 99;
      return clusterLogsSortDir === 'asc' ? valA - valB : valB - valA;
    }

    if (clusterLogsSortBy === 'level') {
      const order = { 'Error': 1, 'Warning': 2, 'Info': 3 };
      valA = order[valA] ?? 99;
      valB = order[valB] ?? 99;
      return clusterLogsSortDir === 'asc' ? valA - valB : valB - valA;
    }

    valA = String(valA).toLowerCase();
    valB = String(valB).toLowerCase();
    const cmp = naturalOrder.compare(valA, valB);
    return clusterLogsSortDir === 'asc' ? cmp : -cmp;
  });

  let html = '';
  filtered.forEach((l, idx) => {
    const envBadge = l.environment === 'PROD'
      ? `<span class="badge badge-prod">PROD</span>`
      : (l.environment === 'DEV' ? `<span class="badge badge-dev">DEV</span>` : `<span class="badge badge-neutral">${escapeHtml(l.environment || '—')}</span>`);

    const levelBadge = `<span class="status-text-stopped">${escapeHtml(l.level === 'Error' ? 'Ошибка' : (l.level === 'Warning' ? 'Предупреждение' : 'Инфо'))}</span>`;

    const stageBadge = `<span class="badge badge-neutral" style="font-family: var(--font-geist-mono);">${escapeHtml(l.stage || '—')}</span>`;

    const serverDisplay = l.server || l.host || '—';
    const timeDisplay = l.timestampLocal || (l.timestamp ? new Date(l.timestamp).toLocaleString('ru-RU') : '—');

    let msgHtml = `<span style="color: var(--color-pale-stone); font-family: var(--font-geist-mono);">${escapeHtml(l.message || '—')}</span>`;
    if (l.details) {
      msgHtml += `<div style="color: var(--color-warm-granite); margin-top: 3px; font-family: var(--font-geist-mono); word-break: break-all;">${escapeHtml(l.details)}</div>`;
    }

    html += `
      <tr>
        <td style="text-align: center; font-family: var(--font-geist-mono); color: var(--color-warm-granite);">${idx + 1}</td>
        <td style="font-family: var(--font-geist-mono); color: var(--color-pale-stone); white-space: nowrap;">${timeDisplay}</td>
        <td style="text-align: center;">${envBadge}</td>
        <td style="font-family: var(--font-geist-mono); font-weight: 600; color: var(--color-bone);">
          ${escapeHtml(serverDisplay)}
        </td>
        <td>${stageBadge}</td>
        <td style="text-align: center;">${levelBadge}</td>
        <td>${msgHtml}</td>
      </tr>
    `;
  });

  tbody.innerHTML = html;
}

if (btnExportClusterHealthExcel) {
  btnExportClusterHealthExcel.addEventListener('click', () => {
    if (clusterHealthFilter === 'logs') {
      if (!clusterLogsData || clusterLogsData.length === 0) {
        showToast('Журнал логов опроса пуст', 'warning');
        return;
      }
      const search = (clusterHealthSearch ? clusterHealthSearch.value : '').trim().toLowerCase();
      const filtered = clusterLogsData.filter(l => {
        if (!search) return true;
        return (l.server && l.server.toLowerCase().includes(search)) ||
               (l.host && l.host.toLowerCase().includes(search)) ||
               (l.stage && l.stage.toLowerCase().includes(search)) ||
               (l.level && l.level.toLowerCase().includes(search)) ||
               (l.message && l.message.toLowerCase().includes(search)) ||
               (l.details && l.details.toLowerCase().includes(search));
      });

      if (filtered.length === 0) {
        showToast('Нет логов для экспорта по текущему фильтру', 'warning');
        return;
      }

      let csv = '\uFEFF"№";"Время";"Среда";"Сервер / Кластер";"Этап";"Уровень";"Диагностика / Текст ошибки";"Подробности"\r\n';
      filtered.forEach((l, idx) => {
        const time = (l.timestampLocal || l.timestamp || '').replace(/"/g, '""');
        const env = (l.environment || '').replace(/"/g, '""');
        const srv = (l.server || l.host || '').replace(/"/g, '""');
        const stg = (l.stage || '').replace(/"/g, '""');
        const lvl = (l.level || '').replace(/"/g, '""');
        const msg = (l.message || '').replace(/"/g, '""');
        const dtl = (l.details || '').replace(/"/g, '""');
        csv += `"${idx + 1}";"${time}";"${env}";"${srv}";"${stg}";"${lvl}";"${msg}";"${dtl}"\r\n`;
      });

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Cluster_Discovery_Logs_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Экспортировано ${filtered.length} записей логов опроса`, 'success');
      return;
    }

    if (!clusterHealthData || clusterHealthData.length === 0) {
      showToast('Нет данных для экспорта', 'warning');
      return;
    }

    const search = (clusterHealthSearch ? clusterHealthSearch.value : '').trim().toLowerCase();
    const filtered = clusterHealthData.filter(item => {
      if (clusterHealthFilter === 'online' && item.status !== 'Online') return false;
      if (clusterHealthFilter === 'empty' && item.status !== 'Empty') return false;
      if (clusterHealthFilter === 'offline' && item.status !== 'Offline' && item.status !== 'Error' && item.status !== 'AuthError') return false;

      if (search) {
        const match = (item.server && item.server.toLowerCase().includes(search)) ||
                      (item.rasAddress && item.rasAddress.toLowerCase().includes(search)) ||
                      (item.platformVersion && item.platformVersion.toLowerCase().includes(search)) ||
                      (item.errorMessage && item.errorMessage.toLowerCase().includes(search)) ||
                      (item.cimStatus && item.cimStatus.toLowerCase().includes(search));
        if (!match) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      showToast('Нет строк для экспорта по текущему фильтру', 'warning');
      return;
    }

    let csv = '\uFEFF"№";"Среда";"Кластер";"RAS Агент";"Статус";"Платформа 1С";"Служба WMI";"Диагностика"\r\n';
    filtered.forEach((c, idx) => {
      const statusText = c.status === 'Online'
        ? 'Онлайн'
        : (c.status === 'Empty' ? 'Онлайн (без баз)' : (c.status === 'AuthError' ? 'Ошибка доступа' : 'Недоступен'));
      const diag = c.status === 'Online'
        ? `ОК. Баз 1С на кластере: ${c.databasesCount}`
        : (c.status === 'Empty' ? 'ОК. Баз 1С на кластере: 0' : (c.errorMessage || '—'));
      const wmi = (c.cimStatus || '—').replace(/"/g, '""');
      csv += `"${idx + 1}";"${c.environment}";"${c.server}";"${c.rasAddress}";"${statusText}";"${c.platformVersion || ''}";"${wmi}";"${diag.replace(/"/g, '""')}"\r\n`;
    });

    const filterName = clusterHealthFilter === 'all' ? 'All' : (clusterHealthFilter === 'online' ? 'Online' : (clusterHealthFilter === 'empty' ? 'Empty' : 'Offline'));
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Cluster_Health_${filterName}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Экспортировано ${filtered.length} кластеров (вкладка: ${clusterHealthFilter})`, 'success');
  });
}

// ============================================================================
// Protected admin views and the public audit log
state.servicesList = [];
state.auditList = [];
let auditOpened = false;
let auditSessionGeneration = 0;
state.restoreItems = [];
state.pendingServiceAction = null;

const loginDialog = document.getElementById('adminLoginDialog');
const loginForm = document.getElementById('adminLoginForm');
const loginError = document.getElementById('adminLoginError');
const loginSubmit = document.getElementById('adminLoginSubmit');
const loginCancel = document.getElementById('adminLoginCancel');
const accessNotice = document.getElementById('accessNotice');
const accessNoticeText = document.getElementById('accessNoticeText');
let pendingAdminView = null;
let adminSessionRevision = 0;
const adminLogout = document.getElementById('adminLogout');

function setAdminIdentity(username) {
  adminSessionRevision++;
  adminLogout.hidden = !username;
  adminLogout.title = username ? 'Выйти из учётной записи ' + username : '';
}

async function readAdminIdentity() {
  const revision = adminSessionRevision;
  try {
    const response = await fetchWithin('/api/admin/session', { cache: 'no-store' });
    if (!response.ok) return;
    const identity = await response.json();
    if (revision === adminSessionRevision) setAdminIdentity(identity.username);
  } catch {
    // Access is checked again when the user opens a protected section.
  }
}

function loseAdminAccess(message = 'Войдите через Active Directory, чтобы открыть этот раздел.') {
  setAdminIdentity(null);
  fileRequest?.abort();
  servicesLoad?.abort();
  restoreLoad?.abort();
  state.fileItems = [];
  state.selectedFilesKeys.clear();
  state.servicesList = [];
  state.restoreItems = [];
  state.activeRestoreOperations.clear();
  state.restoreHistory.clear();
  for (const timer of restorePollingTimers.values()) clearInterval(timer);
  restorePollingTimers.clear();
  for (const body of [filesTableBody, servicesTableBody, restoreTableBody])
    body?.replaceChildren();
  if (restoreResultDialog.open) restoreResultDialog.close();
  if (dbmsDiagnosticDialog.open) dbmsDiagnosticDialog.close();
  returnToDatabases(message);
}

adminLogout.addEventListener('click', async () => {
  adminLogout.disabled = true;
  try {
    const response = await fetchWithin('/api/admin/session', { method: 'DELETE' });
    if (!response.ok) throw new Error();
    loseAdminAccess('Вы вышли из учётной записи.');
  } catch {
    accessNotice.hidden = false;
    accessNoticeText.textContent = 'Не удалось выйти. Повторите попытку.';
  } finally {
    adminLogout.disabled = false;
  }
});

function returnToDatabases(message) {
  switchView('databases');
  scheduleForm.reset();
  closeServiceConfirmModal();
  closeRestoreModal();
  adGroupModal.style.display = 'none';
  closeDatabaseDetails();
  state.currentAdGroupName = '';
  state.currentAdGroupMembers = [];
  auditSessionGeneration++;
  auditOpened = false;
  state.auditList = [];
  auditTableBody.replaceChildren();
  window.__adGroupCache = Object.create(null);
  resetAdAddMemberBar();
  tabBtnDatabases.focus();
  if (message) {
    accessNotice.hidden = false;
    accessNoticeText.textContent = message;
  }
}

document.getElementById('dismissAccessNotice').addEventListener('click', () => {
  accessNotice.hidden = true;
  accessNoticeText.textContent = '';
  tabBtnDatabases.focus();
});

function requestAdminView(view, button) {
  return requestAdminAccess(button.querySelector('.tab-label').textContent, () => switchView(view), button);
}

async function requestAdminAccess(label, proceed, button, { fresh = false, confirm } = {}) {
  if (pendingAdminView) return;
  const request = { proceed, confirm };
  pendingAdminView = request;
  button?.setAttribute('aria-busy', 'true');
  try {
    if (!fresh) {
      const session = await fetchWithin('/api/admin/session', { cache: 'no-store' });
      if (pendingAdminView !== request) return;
      if (session.ok) {
        const identity = await session.json();
        if (pendingAdminView !== request) return;
        if (!identity.username) throw new Error('Некорректный ответ проверки сессии.');
        setAdminIdentity(identity.username);
        accessNotice.hidden = true;
        proceed();
        return;
      }
      if (session.status !== 401 && session.status !== 403) throw new Error();
      setAdminIdentity(null);
    }
    const response = await fetchWithin('/api/admin/session/availability', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    const availability = await response.json();
    if (pendingAdminView !== request) return;
    if (!availability.loginAllowed) {
      returnToDatabases('Для входа через Active Directory откройте приложение по HTTPS.');
      return;
    }
    accessNotice.hidden = true;
    document.getElementById('adminLoginDescription').textContent =
      `${label}. Введите логин и пароль.`;
    loginError.hidden = true;
    loginDialog.showModal();
  } catch {
    if (pendingAdminView === request)
      returnToDatabases('Не удалось проверить доступ. Повторите попытку позже.');
  } finally {
    button?.removeAttribute('aria-busy');
    if (pendingAdminView === request && !loginDialog.open) pendingAdminView = null;
  }
}

function cancelAdminLogin() {
  if (loginSubmit.disabled) return;
  loginDialog.close();
  loginForm.reset();
  pendingAdminView = null;
  returnToDatabases();
}

loginCancel.addEventListener('click', cancelAdminLogin);
loginDialog.addEventListener('cancel', event => {
  event.preventDefault();
  cancelAdminLogin();
});

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (loginSubmit.disabled || !pendingAdminView) return;
  const { proceed, confirm } = pendingAdminView;
  const { username, password } = loginForm.elements;
  loginError.hidden = true;
  loginSubmit.disabled = loginCancel.disabled = true;
  loginSubmit.textContent = 'Проверяем доступ…';
  loginForm.setAttribute('aria-busy', 'true');
  let error = '';
  let result;
  try {
    const credentials = { username: username.value, password: password.value };
    const response = await (confirm ? confirm(credentials) : fetchWithin('/api/admin/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials)
    }, 25000));
    if (response.status === 429) {
      error = 'Слишком много попыток входа. Повторите через минуту.';
    } else if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      error = data.error || (response.status >= 500
        ? 'Сервис входа недоступен. Повторите попытку позже.'
        : 'Не удалось войти через Active Directory.');
    } else {
      result = await response.json();
      if (confirm ? !result.operationId : !result.username)
        throw new Error('Сервер вернул некорректный ответ.');
    }
  } catch (failure) {
    error = confirm
      ? 'Не удалось получить подтверждение запуска. Проверьте список операций перед повторной попыткой.'
      : failure.name === 'TimeoutError'
        ? 'Сервер не ответил на запрос входа. Повторите попытку позже.'
        : 'Не удалось получить ответ сервера. Повторите попытку позже.';
  } finally {
    password.value = '';
    loginSubmit.disabled = loginCancel.disabled = false;
    loginSubmit.textContent = 'Войти';
    loginForm.removeAttribute('aria-busy');
  }
  if (error && !confirm) {
    loginError.textContent = error;
    loginError.hidden = false;
    password.focus();
    return;
  }
  loginForm.reset();
  loginDialog.close();
  pendingAdminView = null;
  if (error) returnToDatabases(error);
  else {
    if (!confirm) {
      setAdminIdentity(result.username);
      auditOpened = false;
    }
    proceed(result);
  }
});

async function adminFetch(url, options) {
  const response = await fetchWithin(url, { ...options, cache: 'no-store' }, 30000);
  if (response.status === 401 ||
      (response.status === 403 && !response.headers.get('content-type'))) {
    if (!adminLogout.hidden || state.activeView !== 'databases') loseAdminAccess();
  }
  return response;
}

// Load Services
let servicesLoad;
async function loadServices(force = false) {
  if (!servicesTableBody || servicesLoad) return;
  servicesLoad = new AbortController();
  const deadline = setTimeout(() => servicesLoad?.abort(), 30000);
  if (!state.servicesList.length)
    renderTableState(servicesTableBody, 11, 'Загружаем список служб 1С…', { loading: true });
  if (btnRefreshServices) btnRefreshServices.disabled = true;
  try {
    const res = await adminFetch(`/api/services?force=${force}`, { signal: servicesLoad.signal });
    if (res.status === 401) return;
    const data = await res.json().catch(() => null);
    if (adminLogout.hidden) return;
    if (!res.ok || !Array.isArray(data))
      throw new Error(data?.error || `Сервер вернул неожиданный ответ (HTTP ${res.status}).`);
    state.servicesList = data;
    renderServicesTable();
  } catch (error) {
    if (adminLogout.hidden) return;
    const detail = error.name === 'AbortError' ? 'Сервер не ответил за 30 секунд.' : error.message;
    if (state.servicesList.length) {
      showToast(`${detail} Показан предыдущий список служб.`, 'error');
    } else {
      renderTableState(servicesTableBody, 11, 'Не удалось получить список служб 1С', {
        detail, retry: () => loadServices(true)
      });
    }
  } finally {
    clearTimeout(deadline);
    servicesLoad = null;
    if (btnRefreshServices) btnRefreshServices.disabled = false;
  }
}

function filterServices() {
  let list = state.servicesList || [];
  const search = (servicesSearchInput ? servicesSearchInput.value : '').trim().toLowerCase();
  const env = servicesEnvSelect ? servicesEnvSelect.value : 'ALL';
  const status = servicesStatusSelect ? servicesStatusSelect.value : 'ALL';

  let filtered = list.filter(s => {
    if (env !== 'ALL' && s.environment !== env) return false;
    if (status !== 'ALL') {
      const isRunning = (s.status || '').toLowerCase() === 'running';
      if (status === 'Running' && !isRunning) return false;
      if (status === 'Stopped' && isRunning) return false;
    }
    if (search) {
      const match = (s.host && s.host.toLowerCase().includes(search)) ||
                    (s.displayName && s.displayName.toLowerCase().includes(search)) ||
                    (s.serviceName && s.serviceName.toLowerCase().includes(search)) ||
                    (s.startName && s.startName.toLowerCase().includes(search)) ||
                    (s.clusterDir && s.clusterDir.toLowerCase().includes(search)) ||
                    (s.clusterPort && s.clusterPort.toString().includes(search)) ||
                    (s.rasPort && s.rasPort.toString().includes(search));
      if (!match) return false;
    }
    return true;
  });

  const sortBy = state.servicesSortBy || 'displayName';
  const sortDir = state.servicesSortDir || 'asc';
  return [...filtered].sort((a, b) => {
    let valA = a[sortBy] ?? '';
    let valB = b[sortBy] ?? '';
    if (sortBy === 'clusterPort' || sortBy === 'rasPort' || sortBy === 'databaseCount') {
      valA = Number(valA) || 0;
      valB = Number(valB) || 0;
      return sortDir === 'asc' ? valA - valB : valB - valA;
    }
    valA = valA.toString().toLowerCase();
    valB = valB.toString().toLowerCase();
    return sortDir === 'asc' ? valA.localeCompare(valB, 'ru') : valB.localeCompare(valA, 'ru');
  });
}

function updateServicesSortHeaders() {
  document.querySelectorAll('th.sortable-services').forEach(th => {
    const field = th.dataset.sort;
    const icon = th.querySelector('.sort-icon');
    if (field === state.servicesSortBy) {
      th.classList.add('sorted');
      th.setAttribute('aria-sort', state.servicesSortDir === 'asc' ? 'ascending' : 'descending');
      if (icon) icon.textContent = state.servicesSortDir === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('sorted');
      th.removeAttribute('aria-sort');
      if (icon) icon.textContent = '⇅';
    }
  });
}

const SERVICE_ACTIONS = {
  'start': {
    title: 'Запуск службы 1С',
    confirm: 'Запустить',
    busy: 'Запуск…',
    hint: 'Запустить службу 1С и RAS',
    danger: false,
    icon: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>'
  },
  'stop': {
    title: 'Остановка службы 1С',
    confirm: 'Остановить',
    busy: 'Остановка…',
    hint: 'Остановить службу 1С и RAS',
    danger: true,
    icon: '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="1.5"/></svg>'
  },
  'restart': {
    title: 'Перезапуск службы 1С',
    confirm: 'Перезапустить',
    busy: 'Перезапуск…',
    hint: 'Перезапустить службу 1С и RAS',
    danger: true,
    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>'
  },
  'restart-clean-cache': {
    title: 'Перезапуск с очисткой кэша',
    confirm: 'Перезапустить и очистить',
    busy: 'Очистка кэша…',
    hint: 'Перезапустить с очисткой серверного кэша snccntx*',
    danger: true,
    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>'
  }
};

const SERVICE_STATES = {
  'running': { text: 'Работает', cls: 'status-text-running' },
  'stopped': { text: 'Остановлена', cls: 'status-text-stopped' },
  'start pending': { text: 'Запускается', cls: 'status-text-pending' },
  'stop pending': { text: 'Останавливается', cls: 'status-text-pending' }
};

state.servicesBusy = new Map();

function serviceKey(s) {
  return `${(s.host || '').toLowerCase()}|${(s.serviceName || '').toLowerCase()}`;
}

function serviceStateView(status) {
  return SERVICE_STATES[(status || '').toLowerCase()] || { text: status || 'Неизвестно', cls: 'status-text-pending' };
}

// "Агент сервера 1С:Предприятия 8.3 (x86-64) Бухгалтерия" -> "Бухгалтерия": the common prefix repeats on every row
function serviceShortName(s) {
  const full = s.displayName || s.serviceName || '';
  const rest = full.replace(/^Агент сервера 1С:Предприятия\s*8\.\d+\s*(\(x86(-64)?\))?\s*/i, '').trim();
  return rest || full;
}

function serviceActionButtons(s, idx) {
  const st = (s.status || '').toLowerCase();
  const allowed = {
    'start': st !== 'running',
    'stop': st !== 'stopped',
    'restart': st === 'running',
    'restart-clean-cache': true
  };
  return Object.entries(SERVICE_ACTIONS).map(([action, meta]) => `
    <button type="button" class="svc-btn${meta.danger ? ' svc-btn-danger' : ''}" ${allowed[action] ? '' : 'disabled'}
      data-action="${action}" data-idx="${idx}" title="${meta.hint}" aria-label="${meta.hint}">${meta.icon}</button>`).join('');
}

function renderServicesTable() {
  if (!servicesTableBody) return;
  const list = filterServices();
  if (state.activeView === 'services') renderPagination(list.length);
  if (list.length === 0) {
    servicesTableBody.innerHTML = `
      <tr>
        <td colspan="11" style="text-align: center; padding: 30px; color: var(--color-warm-granite);">
          Службы 1С не найдены по заданному фильтру
        </td>
      </tr>
    `;
    updateServicesSortHeaders();
    return;
  }

  servicesTableBody.innerHTML = list.map((s, idx) => {
    const busyAction = state.servicesBusy.get(serviceKey(s));
    const stateView = serviceStateView(s.status);
    const statusBadge = busyAction
      ? `<span class="status-text-pending">—</span>`
      : `<span class="${stateView.cls}">${escapeHtml(stateView.text)}</span>`;

    const envBadge = s.environment === 'PROD'
      ? `<span class="badge badge-prod">PROD</span>`
      : `<span class="badge badge-dev">DEV</span>`;

    let rasInfo = `<span class="mono" style="color: var(--color-warm-granite);" title="Служба RAS не найдена">—</span>`;
    if (s.rasPort && s.rasPort > 0) {
      const rasState = serviceStateView(s.rasStatus);
      const rasDot = (s.rasStatus || '').toLowerCase() === 'running' ? 'ras-dot-on' : 'ras-dot-off';
      rasInfo = `<span class="ras-port" title="${escapeHtml(`RAS ${s.rasServiceName || ''}: ${rasState.text}`)}"><span class="ras-dot ${rasDot}"></span>${s.rasPort}</span>`;
    }

    const version = s.platformVersion && s.platformVersion !== 'Unknown' ? s.platformVersion : '';
    const shortName = serviceShortName(s);
    const actions = busyAction
      ? `<span class="svc-busy"><span class="operation-track operation-track-inline" aria-hidden="true"></span>${escapeHtml(SERVICE_ACTIONS[busyAction]?.busy || '')}</span>`
      : `<div class="svc-actions" role="group" aria-label="Управление службой">${serviceActionButtons(s, idx)}</div>`;

    return `
      <tr>
        <td style="text-align: center; font-family: var(--font-geist-mono); color: var(--color-warm-granite);">${idx + 1}</td>
        <td style="text-align: center;">${envBadge}</td>
        <td class="mono svc-host" translate="no" title="${escapeHtml(s.host)}">${escapeHtml(s.host)}</td>
        <td style="text-align: center;" class="mono">${s.clusterPort}</td>
        <td title="${escapeHtml([s.displayName, s.serviceName, version].filter(Boolean).join('\n'))}">
          ${shortName && shortName !== s.serviceName ? `<div class="svc-name">${escapeHtml(shortName)}</div>` : ''}
          <div class="svc-system-name">
            <code class="svc-system-name-value" translate="no">${escapeHtml(s.serviceName || '—')}</code>
            ${version ? `<span class="svc-meta">${escapeHtml(version)}</span>` : ''}
          </div>
        </td>
        <td class="svc-db-count" title="Число баз по последнему успешному опросу">${s.databaseCount ?? '—'}</td>
        <td style="text-align: center;">${statusBadge}</td>
        <td class="mono" style="color: var(--color-pale-stone);" title="${escapeHtml(s.startName)}">${escapeHtml(s.startName || '—')}</td>
        <td class="mono" style="color: var(--color-warm-granite);" title="${escapeHtml(s.clusterDir)}">${escapeHtml(s.clusterDir || '—')}</td>
        <td style="text-align: center;">${rasInfo}</td>
        <td style="text-align: center;">${actions}</td>
      </tr>
    `;
  }).join('');

  updateServicesSortHeaders();

  servicesTableBody.querySelectorAll('.svc-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const service = list[parseInt(btn.dataset.idx, 10)];
      if (!service || state.servicesBusy.has(serviceKey(service))) return;
      openServiceConfirmModal(service, btn.dataset.action);
    });
  });
}

function closeServiceConfirmModal() {
  if (serviceConfirmModal) {
    serviceConfirmModal.classList.remove('open');
    serviceConfirmModal.style.display = 'none';
  }
  state.pendingServiceAction = null;
}

function openServiceConfirmModal(service, action) {
  const meta = SERVICE_ACTIONS[action];
  if (!meta) return;
  state.pendingServiceAction = { service, action };

  if (confirmModalTitle) confirmModalTitle.textContent = meta.title;
  if (confirmModalBodyText) {
    confirmModalBodyText.innerHTML = `
      <div class="svc-confirm-grid">
        <span>Служба</span><strong>${escapeHtml(service.displayName || service.serviceName)}</strong>
        <span translate="no">serviceName</span><span class="mono" translate="no">${escapeHtml(service.serviceName || '—')}</span>
        <span>Сервер (host)</span><span class="mono" translate="no">${escapeHtml(service.host)}</span>
        <span>Порт кластера</span><span class="mono">${escapeHtml(String(service.clusterPort))}</span>
        ${service.rasServiceName ? `<span>RAS</span><span class="mono">${escapeHtml(service.rasServiceName)}${service.rasPort ? ` · ${service.rasPort}` : ''}</span>` : ''}
        ${action === 'restart-clean-cache' ? `<span>Каталог кластера</span><span class="mono">${escapeHtml(service.clusterDir || 'не определён')}</span>` : ''}
      </div>
    `;
  }

  if (confirmModalWarning) {
    const port = escapeHtml(String(service.clusterPort));
    const warnings = {
      'stop': `Кластер на порту ${port} станет недоступен: сеансы пользователей будут завершены, рабочие процессы rphost и rmngr остановлены.`,
      'restart': `Все сеансы пользователей кластера на порту ${port} будут завершены.`,
      'restart-clean-cache': service.clusterDir
        ? `Служба будет остановлена, из каталога кластера удалены папки сеансового кэша <code>snccntx*</code>, затем служба запустится. Все сеансы пользователей будут завершены.`
        : `Каталог кластера не определён: служба будет перезапущена без очистки кэша, операция завершится с ошибкой.`
    };
    confirmModalWarning.innerHTML = warnings[action] || '';
    confirmModalWarning.style.display = warnings[action] ? 'block' : 'none';
  }

  if (confirmModalSpinner) confirmModalSpinner.style.display = 'none';
  if (confirmModalButtons) confirmModalButtons.style.display = 'flex';
  if (btnExecuteServiceAction) {
    btnExecuteServiceAction.disabled = false;
    btnExecuteServiceAction.textContent = meta.confirm;
  }
  if (serviceConfirmModal) {
    serviceConfirmModal.classList.add('open');
    serviceConfirmModal.style.display = 'flex';
  }
}

if (confirmModalClose) confirmModalClose.addEventListener('click', closeServiceConfirmModal);
if (btnCancelServiceAction) btnCancelServiceAction.addEventListener('click', closeServiceConfirmModal);

// The modal closes right away; progress is shown in the row, so other services stay manageable
async function executeServiceAction(service, action) {
  const key = serviceKey(service);
  state.servicesBusy.set(key, action);
  renderServicesTable();

  try {
    const res = await adminFetch('/api/services/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: service.host, serviceName: service.serviceName, action })
    });
    let result;
    try {
      result = await res.json();
    } catch {
      throw new Error(`HTTP ${res.status}`);
    }

    // The list may have been reloaded meanwhile: patch the current object, not the captured one
    const current = (state.servicesList || []).find(s => serviceKey(s) === key);
    if (current) {
      if (result.currentStatus && result.currentStatus !== 'Unknown') current.status = result.currentStatus;
      if (result.rasStatus) current.rasStatus = result.rasStatus;
    }
    showToast(result.message || (result.success ? 'Операция выполнена' : `Ошибка выполнения операции (HTTP ${res.status})`),
      result.success ? 'success' : 'error');
  } catch (err) {
    showToast('Ошибка при вызове операции: ' + err.message, 'error');
  } finally {
    state.servicesBusy.delete(key);
    renderServicesTable();
  }
}

if (btnExecuteServiceAction) {
  btnExecuteServiceAction.addEventListener('click', () => {
    if (!state.pendingServiceAction) return;
    const { service, action } = state.pendingServiceAction;
    closeServiceConfirmModal();
    executeServiceAction(service, action);
  });
}

// Services Search & Filters
if (servicesSearchInput) servicesSearchInput.addEventListener('input', () => renderServicesTable());
if (servicesEnvSelect) servicesEnvSelect.addEventListener('change', () => renderServicesTable());
if (servicesStatusSelect) servicesStatusSelect.addEventListener('change', () => renderServicesTable());
if (btnRefreshServices) btnRefreshServices.addEventListener('click', () => loadServices(true));

// Load Audit Logs
let auditLoading = false;
async function loadAuditLogs(force = false) {
  if (!auditTableBody || auditLoading) return;
  if (!force && state.auditList && state.auditList.length > 0) {
    renderAuditTable();
    return;
  }
  auditLoading = true;
  const generation = auditSessionGeneration;
  const hasExisting = state.auditList && state.auditList.length > 0;
  if (!hasExisting) {
    auditTableBody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align: center; padding: 30px;">
          <div class="loading-container">
            <span class="operation-track" aria-hidden="true"></span>
            <span>Загрузка записей аудита...</span>
          </div>
        </td>
      </tr>
    `;
  }
  try {
    if (!auditOpened) {
      const opened = await adminFetch('/api/services/audit/open', { method: 'POST' });
      if (generation !== auditSessionGeneration) return;
      auditOpened = opened.ok;
      if (!opened.ok) showToast('Не удалось записать открытие журнала.', 'warning');
    }

    const res = await adminFetch('/api/services/audit?limit=300');
    if (res.status === 401 || (res.status === 403 && state.activeView !== 'audit')) return;
    auditTableBody.style.opacity = '1';
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error('Бэкенд вернул HTML вместо JSON. Убедитесь, что служба запущена со свежей сборкой.');
    }
    const entries = await res.json();
    if (generation !== auditSessionGeneration) return;
    if (!Array.isArray(entries)) throw new Error('Сервер вернул неверный формат журнала.');
    if (!hasExisting || JSON.stringify(state.auditList) !== JSON.stringify(entries)) {
      state.auditList = entries;
      renderAuditTable();
    }
  } catch (err) {
    if (generation !== auditSessionGeneration) return;
    auditTableBody.style.opacity = '1';
    if (hasExisting) {
      if (typeof showToast === 'function') {
        showToast(`Не удалось обновить журнал аудита: ${err.message}`, 'warning');
      }
      renderAuditTable();
    } else {
      auditTableBody.innerHTML = `
        <tr>
          <td colspan="9" style="text-align: center; padding: 30px; color: var(--color-signal-orange);">
            <div style="font-weight: 500; margin-bottom: 8px;">Ошибка загрузки журнала аудита: ${escapeHtml(err.message)}</div>
            <div style="font-size: 11.5px; color: var(--color-warm-granite); margin-bottom: 14px;">Возможно, служба перезапускается или временно недоступна по сети.</div>
            <button class="btn btn-secondary btn-sm" onclick="window.loadAuditLogs ? window.loadAuditLogs(true) : loadAuditLogs(true)" style="cursor: pointer;">
              Повторить попытку
            </button>
          </td>
        </tr>
      `;
    }
  } finally {
    auditLoading = false;
    auditTableBody.style.opacity = '1';
  }
}
window.loadAuditLogs = loadAuditLogs;

function parseAuditTimestamp(item) {
  if (!item) return 0;
  if (item.timestampUtc) {
    const t = new Date(item.timestampUtc).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  if (item.timestamp) {
    if (typeof item.timestamp === 'number') return item.timestamp;
    const t = new Date(item.timestamp).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  if (item.timestampLocal) {
    const p = item.timestampLocal.split(/[\s.:]+/);
    if (p.length >= 6) {
      const t = new Date(Number(p[2]), Number(p[1]) - 1, Number(p[0]), Number(p[3]), Number(p[4]), Number(p[5])).getTime();
      if (!isNaN(t) && t > 0) return t;
    }
    const t = new Date(item.timestampLocal).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  return 0;
}

function filterAudit() {
  let list = state.auditList || [];
  const search = (auditSearchInput ? auditSearchInput.value : '').trim().toLowerCase();
  let filtered = list;
  if (search) {
    filtered = list.filter(e => {
      return (e.host && e.host.toLowerCase().includes(search)) ||
             (e.clientHostName && e.clientHostName.toLowerCase().includes(search)) ||
             (e.username && e.username.toLowerCase().includes(search)) ||
             (e.clientIp && e.clientIp.toLowerCase().includes(search)) ||
             (e.displayName && e.displayName.toLowerCase().includes(search)) ||
             (e.serviceName && e.serviceName.toLowerCase().includes(search)) ||
             (e.action && e.action.toLowerCase().includes(search)) ||
             auditActionLabel(e).toLowerCase().includes(search) ||
             auditStatus(e).label.toLowerCase().includes(search) ||
             (e.status && e.status.toLowerCase().includes(search)) ||
             (e.errorMessage && e.errorMessage.toLowerCase().includes(search));
    });
  }

  const sortBy = state.auditSortBy || 'timestamp';
  const sortDir = state.auditSortDir || 'desc';
  if (['timestamp', 'timestampUtc', 'timestampLocal'].includes(sortBy)) {
    const direction = sortDir === 'asc' ? 1 : -1;
    return filtered.map(entry => ({ entry, time: parseAuditTimestamp(entry) }))
      .sort((a, b) => direction * (a.time - b.time))
      .map(row => row.entry);
  }
  return [...filtered].sort((a, b) => {
    if (sortBy === 'actor') {
      const cmp = (a.username || a.clientIp || '').localeCompare(b.username || b.clientIp || '', 'ru');
      return sortDir === 'asc' ? cmp : -cmp;
    }
    if (sortBy === 'durationMs' || sortBy === 'clusterPort' || sortBy === 'rasPort') {
      const valA = Number(a[sortBy]) || 0;
      const valB = Number(b[sortBy]) || 0;
      return sortDir === 'asc' ? valA - valB : valB - valA;
    }
    const value = entry => sortBy === 'action' ? auditActionLabel(entry)
      : sortBy === 'status' ? auditStatus(entry).label : String(entry[sortBy] ?? '');
    const valA = value(a);
    const valB = value(b);
    return sortDir === 'asc' ? naturalOrder.compare(valA, valB) : naturalOrder.compare(valB, valA);
  });
}

const AUDIT_CLIENT_PALETTE = [
  { color: '#5dade2', glow: 'rgba(93, 173, 226, 0.45)', bg: 'rgba(93, 173, 226, 0.10)', border: 'rgba(93, 173, 226, 0.28)' }, // Slate Sky
  { color: '#58d68d', glow: 'rgba(88, 214, 141, 0.45)', bg: 'rgba(88, 214, 141, 0.10)', border: 'rgba(88, 214, 141, 0.28)' }, // Sage Mint
  { color: '#f5b041', glow: 'rgba(245, 176, 65, 0.45)', bg: 'rgba(245, 176, 65, 0.10)', border: 'rgba(245, 176, 65, 0.28)' }, // Warm Amber
  { color: '#af7ac5', glow: 'rgba(175, 122, 197, 0.45)', bg: 'rgba(175, 122, 197, 0.10)', border: 'rgba(175, 122, 197, 0.28)' }, // Amethyst Slate
  { color: '#48c9b0', glow: 'rgba(72, 201, 176, 0.45)', bg: 'rgba(72, 201, 176, 0.10)', border: 'rgba(72, 201, 176, 0.28)' }, // Pale Teal
  { color: '#f1948a', glow: 'rgba(241, 148, 138, 0.45)', bg: 'rgba(241, 148, 138, 0.10)', border: 'rgba(241, 148, 138, 0.28)' }, // Dusty Rose
  { color: '#7fb3d5', glow: 'rgba(127, 179, 213, 0.45)', bg: 'rgba(127, 179, 213, 0.10)', border: 'rgba(127, 179, 213, 0.28)' }, // Steel Blue
  { color: '#eb984e', glow: 'rgba(235, 152, 78, 0.45)', bg: 'rgba(235, 152, 78, 0.10)', border: 'rgba(235, 152, 78, 0.28)' }, // Copper Ochre
  { color: '#d7bde2', glow: 'rgba(215, 189, 226, 0.45)', bg: 'rgba(215, 189, 226, 0.10)', border: 'rgba(215, 189, 226, 0.28)' }, // Lavender Gray
  { color: '#a2d9ce', glow: 'rgba(162, 217, 206, 0.45)', bg: 'rgba(162, 217, 206, 0.10)', border: 'rgba(162, 217, 206, 0.28)' }  // Seafoam Slate
];

function getAuditClientPalette(key) {
  if (!key || key === '-' || key === '—') {
    return { color: 'var(--color-warm-granite)', glow: 'transparent', bg: 'transparent', border: 'transparent' };
  }
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash) + key.charCodeAt(i);
    hash |= 0;
  }
  const idx = Math.abs(hash) % AUDIT_CLIENT_PALETTE.length;
  return AUDIT_CLIENT_PALETTE[idx];
}

function toggleAuditClientFilter(key) {
  if (!auditSearchInput) return;
  const currentVal = auditSearchInput.value.trim().toLowerCase();
  const targetVal = key.trim().toLowerCase();
  if (currentVal === targetVal) {
    auditSearchInput.value = '';
    showToast('Фильтр по пользователю или IP сброшен', 'info');
  } else {
    auditSearchInput.value = key;
    showToast(`Фильтр по пользователю или IP: ${key} (кликните повторно для сброса)`, 'info');
  }
  renderAuditTable();
}

function updateAuditSortHeaders() {
  document.querySelectorAll('th.sortable-audit').forEach(th => {
    const field = th.dataset.sort;
    const icon = th.querySelector('.sort-icon');
    if (field === state.auditSortBy) {
      th.classList.add('sorted');
      th.setAttribute('aria-sort', state.auditSortDir === 'asc' ? 'ascending' : 'descending');
      if (icon) icon.textContent = state.auditSortDir === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('sorted');
      th.removeAttribute('aria-sort');
      if (icon) icon.textContent = '⇅';
    }
  });
}

const AUDIT_ACTIONS = new Map([
  ['AD_LOGIN', 'Вход через AD'],
  ['AUDIT_OPEN', 'Открытие журнала'],
  ['AD_RESTORE_CONFIRMATION', 'Подтверждение восстановления'],
  ['VIEW_AUDIT_CONSOLE', 'Просмотр журнала'],
  ['VIEW_SERVICES_CONSOLE', 'Просмотр служб'],
  ['VIEW_RESTORE_CONSOLE', 'Просмотр восстановления'],
  ['OPEN_AUDIT_CONSOLE', 'Открытие журнала'],
  ['OPEN_SERVICES_CONSOLE', 'Открытие списка служб'],
  ['OPEN_RESTORE_CONSOLE', 'Открытие списка восстановления'],
  ['CLOSE_AUDIT_CONSOLE', 'Закрытие журнала'],
  ['CLOSE_SERVICES_CONSOLE', 'Закрытие списка служб'],
  ['CLOSE_RESTORE_CONSOLE', 'Закрытие списка восстановления'],
  ['START', 'Запуск службы'],
  ['STOP', 'Остановка службы'],
  ['RESTART', 'Перезапуск службы'],
  ['RESTART_CLEAN_CACHE', 'Перезапуск с очисткой кэша'],
  ['RESTART-CLEAN-CACHE', 'Перезапуск с очисткой кэша'],
  ['SERVICE_SCHEDULE_CREATE', 'Создание задания планировщика'],
  ['SERVICE_SCHEDULE_CANCEL', 'Отмена задания планировщика'],
  ['AD_ADD_MEMBER', 'Добавление участника AD'],
  ['AD_REMOVE_MEMBER', 'Удаление участника AD'],
  ['START_RESTORE_DATABASE', 'Запуск восстановления'],
  ['RESTORE_DATABASE', 'Восстановление базы'],
  ['REJECT_RESTORE_NOT_DEV', 'Восстановление отклонено'],
  ['REJECT_RESTORE_PROD', 'Восстановление отклонено'],
  ['REJECT_RESTORE_NOT_WHITELISTED', 'Восстановление отклонено'],
  ['REJECT_RESTORE_SYSTEM_DB', 'Восстановление отклонено']
]);

function auditActionLabel(entry) {
  return AUDIT_ACTIONS.get(entry.action) ?? entry.action ?? '—';
}

function auditRestoreHasCleanupError(entry) {
  return entry.action === 'RESTORE_DATABASE' && entry.status?.toUpperCase() !== 'SUCCESS' &&
    (entry.databaseRestored || entry.errorMessage?.startsWith('Из '));
}

function auditStatus(entry) {
  if ((entry.action || '').startsWith('VIEW_')) return { label: 'Просмотр', tone: 'view' };
  const status = entry.status?.toUpperCase();
  if (status === 'SUCCESS') return { label: 'Выполнено', tone: 'success' };
  if (status === 'QUEUED') return { label: 'Принято', tone: 'info' };
  if (auditRestoreHasCleanupError(entry)) return { label: 'С замечанием', tone: 'warning' };
  return { label: 'Ошибка', tone: 'failed' };
}

function renderAuditTable() {
  if (!auditTableBody) return;
  const list = filterAudit();
  if (state.activeView === 'audit') renderPagination(list.length);
  if (list.length === 0) {
    auditTableBody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align: center; padding: 30px; color: var(--color-warm-granite);">
          Записи аудита отсутствуют
        </td>
      </tr>
    `;
    updateAuditSortHeaders();
    return;
  }

  auditTableBody.innerHTML = list.map((e, idx) => {
    const status = auditStatus(e);
    const statusBadge = `<span class="audit-status-${status.tone}">${status.label}</span>`;
    const fullResult = e.errorMessage?.trim() || '';
    const restoreIssue = e.action === 'RESTORE_DATABASE' && ['failed', 'warning'].includes(status.tone);
    const resultText = e.spaceShortages?.length ? e.spaceShortages[0]
      : auditRestoreHasCleanupError(e) ? 'База восстановлена, очистка завершилась ошибкой'
      : fullResult.split(/\r?\n/, 1)[0] || ({
        success: 'Успешно', failed: 'Причина не указана', info: 'В очереди', view: ''
      }[status.tone] || '');
    const hasDetails = restoreIssue || fullResult.includes('\n') || fullResult.length > 42;
    const actionBadge = `<span title="${escapeHtml(e.action)}">${escapeHtml(auditActionLabel(e))}</span>`;

    const serverPortDisplay = (e.clusterPort && e.clusterPort > 0)
      ? `${escapeHtml(e.host)}:${e.clusterPort}`
      : ((e.rasPort && e.rasPort > 0)
        ? `${escapeHtml(e.host)}:${e.rasPort}`
        : escapeHtml(e.host || '—'));

    const durationSec = e.durationMs > 0 ? `${durationFormat.format(e.durationMs / 1000)} с` : '—';
    let cleanIp = (e.clientIp || '').trim();
    if (cleanIp.startsWith('::ffff:')) cleanIp = cleanIp.substring(7);
    if (cleanIp === '::1') cleanIp = '127.0.0.1';
    const clientKey = e.username || cleanIp || (e.clientHostName || '').trim() || '—';
    const pal = getAuditClientPalette(clientKey);
    const clientTitle = [e.username, cleanIp, e.clientHostName]
      .filter(Boolean).filter((value, index, values) => values.indexOf(value) === index)
      .map(escapeHtml).join(' · ');

    const clientPill = clientKey !== '—'
      ? `<button type="button" class="audit-client-pill" data-client="${escapeHtml(clientKey)}" style="--client-color: ${pal.color}; --client-bg: ${pal.bg}; --client-border: ${pal.border}; --client-glow: ${pal.glow};" title="${clientTitle} • Нажмите для быстрой фильтрации">
           <span class="audit-client-kind">${e.username ? 'AD' : 'IP'}</span>
           <span class="audit-client-ip">${escapeHtml(clientKey)}</span>
         </button>`
      : `<span style="color: var(--color-warm-granite);">—</span>`;

    return `
      <tr data-client="${escapeHtml(clientKey)}">
        <td style="text-align: center; font-family: var(--font-geist-mono); color: var(--color-warm-granite);">${idx + 1}</td>
        <td class="mono" style="color: var(--color-pale-stone);">${escapeHtml(e.timestampLocal || '-')}</td>
        <td>${clientPill}</td>
        <td class="mono" style="font-weight: 600; color: var(--color-bone);">${serverPortDisplay}</td>
        <td>
          <span title="${escapeHtml(e.displayName || e.serviceName)}">${escapeHtml(e.displayName || e.serviceName)}</span>
        </td>
        <td style="text-align: center;">${actionBadge}</td>
        <td style="text-align: center;">${statusBadge}</td>
        <td class="mono" style="text-align: right;">${durationSec}</td>
        <td class="audit-result-cell">
          <span class="audit-result-summary" title="${escapeHtml(resultText)}">${escapeHtml(resultText)}</span>
          ${hasDetails ? `<button type="button" class="btn btn-ghost btn-sm audit-result-button" data-audit-result="${escapeHtml(e.id)}">Подробности</button>` : ''}
        </td>
      </tr>
    `;
  }).join('');

  updateAuditSortHeaders();

  // Wire interactive hover & quick filter click for client pills
  auditTableBody.querySelectorAll('.audit-client-pill').forEach(pill => {
    const key = pill.dataset.client;
    if (!key || key === '—') return;

    pill.addEventListener('mouseenter', () => {
      const pal = getAuditClientPalette(key);
      const rows = auditTableBody.querySelectorAll('tr');
      rows.forEach(tr => {
        if (tr.dataset.client === key) {
          tr.classList.add('audit-row-highlight');
          tr.style.setProperty('--highlight-color', pal.color);
        }
      });
    });

    pill.addEventListener('mouseleave', () => {
      const rows = auditTableBody.querySelectorAll('tr');
      rows.forEach(tr => {
        if (tr.dataset.client === key) {
          tr.classList.remove('audit-row-highlight');
          tr.style.removeProperty('--highlight-color');
        }
      });
    });

    pill.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleAuditClientFilter(key);
    });
  });
}

if (auditSearchInput) auditSearchInput.addEventListener('input', () => renderAuditTable());
if (btnRefreshAudit) btnRefreshAudit.addEventListener('click', () => loadAuditLogs(true));

// Sorting Click Handlers for Services, Audit, Cluster Health & Cluster Logs
document.querySelectorAll('th.sortable-services').forEach(th => {
  th.addEventListener('click', () => {
    if (isColumnResizing) return;
    const field = th.dataset.sort;
    if (state.servicesSortBy === field) {
      state.servicesSortDir = state.servicesSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.servicesSortBy = field;
      state.servicesSortDir = 'asc';
    }
    renderServicesTable();
  });
});

document.querySelectorAll('th.sortable-audit').forEach(th => {
  th.addEventListener('click', () => {
    if (isColumnResizing) return;
    const field = th.dataset.sort;
    if (state.auditSortBy === field) {
      state.auditSortDir = state.auditSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.auditSortBy = field;
      state.auditSortDir = 'desc';
    }
    renderAuditTable();
  });
});

document.querySelectorAll('th.sortable-cluster-health').forEach(th => {
  th.addEventListener('click', () => {
    if (isColumnResizing) return;
    const field = th.dataset.sort;
    if (clusterHealthSortBy === field) {
      clusterHealthSortDir = clusterHealthSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      clusterHealthSortBy = field;
      clusterHealthSortDir = 'asc';
    }
    renderClusterHealthTable();
  });
});

document.querySelectorAll('th.sortable-cluster-logs').forEach(th => {
  th.addEventListener('click', () => {
    if (isColumnResizing) return;
    const field = th.dataset.sort;
    if (clusterLogsSortBy === field) {
      clusterLogsSortDir = clusterLogsSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      clusterLogsSortBy = field;
      clusterLogsSortDir = field === 'timestamp' ? 'desc' : 'asc';
    }
    renderClusterLogsTable();
  });
});

// ============================================================================
// SECRET RESTORE DATABASES CONSOLE LOGIC
// ============================================================================

let currentRestoreTarget = null;
let currentTimelinePoints = [];
const restorePollingTimers = new Map();

function formatRestoreBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 Б';
  const k = 1024;
  const sizes = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return (bytes / Math.pow(k, i)).toFixed(1) + ' ' + sizes[i];
}

function formatEstimatedTime(est) {
  if (!est) return 'оценка...';
  if (typeof est === 'string') {
    const parts = est.split(':');
    if (parts.length >= 3) {
      const h = parseInt(parts[0], 10) || 0;
      const m = parseInt(parts[1], 10) || 0;
      const s = Math.round(parseFloat(parts[2])) || 0;
      if (h > 0) return `~${h} ч ${m} мин`;
      if (m > 0) return `~${m} мин ${s} с`;
      if (s > 0) return `~${s} с`;
    }
  }
  return 'оценка...';
}

function createRestoreExclusionMatcher(masks) {
  const exact = new Set();
  const wildcards = [];
  for (const mask of masks) {
    if (typeof mask !== 'string' || !mask.trim()) continue;
    const pattern = mask.trim();
    exact.add(pattern.toLowerCase());
    if (pattern.includes('*') || pattern.includes('?')) {
      const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
      wildcards.push(new RegExp('^' + escaped + '$', 'i'));
    }
  }
  return value => {
    const name = value?.trim();
    return !!name && (exact.has(name.toLowerCase()) || wildcards.some(mask => mask.test(name)));
  };
}

let restoreLoad;
let restoreLoadError = false;
let restoreFilterCache;
const restoreCollator = new Intl.Collator('ru');
const restoreMoscowDay = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow' });
const restoreMoscowTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit'
});

function rememberRestore(targetServer, targetDatabase, restoredAt) {
  if (!targetServer || !targetDatabase || !restoredAt) return;
  const time = new Date(restoredAt);
  if (!Number.isFinite(time.getTime()) || restoreMoscowDay.format(time) !== restoreMoscowDay.format(new Date())) return;
  const key = (targetServer + ':' + targetDatabase).toLowerCase();
  if (!state.restoreHistory.has(key) || state.restoreHistory.get(key) < time) {
    state.restoreHistory.set(key, time);
  }
}

function restoreCompleted(op) {
  return op && (op.status === 'Completed' || op.status === 2 || op.status === 'COMPLETED');
}

async function loadRestoreData(force = false) {
  if (!restoreTableBody) return;
  if (!force && restoreLoad) return;
  if (!force && !restoreLoadError && state.restoreItems.length > 0) {
    renderRestoreTable();
    return;
  }

  restoreLoad?.abort();
  const request = new AbortController();
  restoreLoad = request;
  restoreLoadError = false;
  restoreTableView.setAttribute('aria-busy', 'true');
  const { signal } = request;
  restoreTableBody.innerHTML = `
    <tr>
      <td colspan="6" style="text-align: center; padding: 30px;">
        <div class="loading-container">
          <span class="operation-track" aria-hidden="true"></span>
          <span>Загрузка DEV-баз для восстановления...</span>
        </div>
      </td>
    </tr>
  `;

  try {
    const excludedMasks = [
      'master', 'model', 'msdb', 'tempdb', 'distribution', 'susdb',
      'dbadb', 'dbasqlperformance', 'reportserver*', 'reportservertempdb'
    ];
    const configTask = adminFetch('/api/restore/config', { signal })
      .then(response => response.ok ? response.json() : null)
      .catch(() => null);
    const [res, config] = await Promise.all([
      fetch('/api/databases?environment=DEV&pageSize=0', { signal }),
      configTask
    ]);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (signal.aborted) return;
    if (Array.isArray(config?.excludedDatabases)) {
      excludedMasks.push(...config.excludedDatabases);
    }
    const isExcluded = createRestoreExclusionMatcher(excludedMasks);
    state.restoreItems = (data.items || []).filter(item =>
      item.environment?.toUpperCase() === 'DEV' && !isExcluded(item.name) && !isExcluded(item.sqlDbName)
    );

    const historyTask = adminFetch('/api/restore/history/today', { signal })
      .then(async response => {
        if (!response.ok) return;
        const history = await response.json();
        if (!signal.aborted && Array.isArray(history)) {
          history.forEach(entry => rememberRestore(entry.targetServer, entry.targetDatabase, entry.restoredAt));
        }
      })
      .catch(error => {
        if (!signal.aborted) console.warn('Не удалось загрузить историю восстановления:', error);
      });

    try {
      const activeRes = await adminFetch('/api/restore/active', { signal });
      if (activeRes.ok) {
        const activeList = await activeRes.json();
        if (signal.aborted) return;
        if (Array.isArray(activeList)) {
          activeList.forEach(op => {
            const opKey = `${op.targetServer}:${op.targetDatabase}`;
            state.activeRestoreOperations.set(opKey, op);
            if (restoreCompleted(op)) rememberRestore(op.targetServer, op.targetDatabase, op.endTime);
            const running = op.status === 'Running' || op.status === 'Queued' || op.status === 'RUNNING';
            if (running && !restorePollingTimers.has(op.operationId)) {
              pollRestoreOperation(op.operationId, opKey);
            }
          });
        }
      }
    } catch (err) {
      if (signal.aborted) return;
      console.warn('Не удалось загрузить активные операции восстановления:', err);
    }

    await historyTask;
    if (signal.aborted) return;
  } catch (err) {
    if (signal.aborted) return;
    restoreLoadError = true;
    restoreTableBody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; padding: 30px; color: var(--color-signal-orange);">
          Не удалось загрузить DEV-базы (${escapeHtml(err.message)}). Нажмите «Обновить», чтобы повторить.
        </td>
      </tr>
    `;
  } finally {
    if (restoreLoad === request) {
      restoreLoad = null;
      restoreTableView.removeAttribute('aria-busy');
      if (!signal.aborted && !restoreLoadError) renderRestoreTable();
    }
  }
}

function filterRestore() {
  const items = state.restoreItems;
  const search = restoreSearchInput.value.trim().toLowerCase();
  const issuesOnly = restoreIssuesOnly.checked;
  const sortBy = state.restoreSortBy || 'name';
  const sortDir = state.restoreSortDir || 'asc';
  const key = JSON.stringify([search, issuesOnly, sortBy, sortDir]);
  if (restoreFilterCache?.items === items && restoreFilterCache.key === key) {
    return restoreFilterCache.rows;
  }

  const rows = items.filter(item => {
    if (issuesOnly && !restoreMetadataStatus(item)) return false;
    return !search || [item.name, item.cluster, item.sql, item.sqlHost, item.sqlDbName]
      .some(value => value?.toLowerCase().includes(search));
  });
  const sortValue = item => {
    if (sortBy === 'sql') return item.sqlDisplay ?? item.sql;
    if (sortBy === 'sqldbname') return item.sqlDbName;
    if (sortBy === 'env') return item.environment;
    return item[sortBy];
  };
  const direction = sortDir === 'asc' ? 1 : -1;
  // Normalize once per row instead of twice per comparison.
  const sorted = rows.map(item => ({ item, key: String(sortValue(item) ?? '').toLowerCase() }));
  sorted.sort((a, b) => direction * restoreCollator.compare(a.key, b.key));
  for (let i = 0; i < rows.length; i++) rows[i] = sorted[i].item;
  restoreFilterCache = { items, key, rows };
  return rows;
}

function updateRestoreSortHeaders() {
  document.querySelectorAll('th.sortable-restore').forEach(th => {
    const field = th.dataset.sort;
    const icon = th.querySelector('.sort-icon');
    if (field === state.restoreSortBy) {
      th.classList.add('sorted');
      th.setAttribute('aria-sort', state.restoreSortDir === 'asc' ? 'ascending' : 'descending');
      if (icon) icon.textContent = state.restoreSortDir === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('sorted');
      th.removeAttribute('aria-sort');
      if (icon) icon.textContent = '⇅';
    }
  });
}

function restoreMetadataStatus(item) {
  return item.dbmsMetadataStatus?.trim()
    || (metadataValue(item.sql) === '—' || metadataValue(item.sqlDbName) === '—'
      ? 'Причина не записана. Обновите каталог.' : '');
}

const dbmsAccessDenied = 'RAS отклонил доступ к параметрам базы';

function renderDbmsDiagnosticButton(status, index, fallback = '—') {
  if (!status) return fallback;
  const label = status.startsWith(dbmsAccessDenied) ? 'Нет доступа' : 'Подробнее';
  return `<button type="button" class="btn btn-dark btn-sm dbms-diagnostic-button" data-dbms-diagnostic="${index}">${label}</button>`;
}

let restoreMidnightTimer;

function refreshRestoreHistoryDay() {
  clearTimeout(restoreMidnightTimer);
  const now = Date.now();
  const today = restoreMoscowDay.format(now);
  restoreTableBody?.querySelectorAll('[data-restore-history-day]').forEach(note => {
    if (note.dataset.restoreHistoryDay !== today) note.remove();
  });
  for (const [key, restoredAt] of state.restoreHistory) {
    if (restoreMoscowDay.format(restoredAt) !== today) state.restoreHistory.delete(key);
  }

  const moscowOffset = 3 * 60 * 60 * 1000;
  const moscowDate = new Date(now + moscowOffset);
  const nextMidnight = moscowDate.setUTCHours(24, 0, 0, 0) - moscowOffset;
  restoreMidnightTimer = setTimeout(refreshRestoreHistoryDay, nextMidnight - now);
}

refreshRestoreHistoryDay();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshRestoreHistoryDay();
});
window.addEventListener('pageshow', refreshRestoreHistoryDay);

function renderRestoreTable() {
  if (!restoreTableBody || restoreLoad || restoreLoadError) return;
  const list = filterRestore();
  if (state.activeView === 'restore') renderPagination(list.length);
  if (list.length === 0) {
    restoreTableBody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; padding: 30px; color: var(--color-warm-granite);">
          ${state.restoreItems.length === 0 ? 'В каталоге нет DEV-баз для восстановления.'
            : restoreSearchInput.value.trim() ? 'По запросу и выбранным фильтрам базы не найдены.'
            : 'У DEV-баз нет замечаний по параметрам СУБД.'}
        </td>
      </tr>
    `;
    updateRestoreSortHeaders();
    return;
  }

  const today = restoreMoscowDay.format(new Date());
  restoreTableBody.innerHTML = list.map((b, idx) => {
    const sql = metadataValue(b.sqlDisplay || b.sql);
    const sqlDbName = metadataValue(b.sqlDbName);
    const hasRestoreTarget = metadataValue(b.sql) !== '—' && sqlDbName !== '—';
    const status = restoreMetadataStatus(b);
    const opKey = `${b.sql || ''}:${b.sqlDbName || ''}`;
    const op = state.activeRestoreOperations.get(opKey);
    const safeId = opKey.replace(/[^a-zA-Z0-9_-]/g, '_');

    const isRunning = op && (op.status === 'Running' || op.status === 'Queued' || op.status === 0 || op.status === 1 || op.status === 'RUNNING');
    const isCompleted = restoreCompleted(op);
    const isFailed = op && (op.status === 'Failed' || op.status === 3 || op.status === 'FAILED');

    let actionContent = '';
    if (isRunning) {
      const p = Math.max(5, Math.min(100, Math.round(op.percentComplete || 0)));
      const stageText = op.stage || op.currentStage || 'Восстановление…';
      let timerStr = 'осталось: оценка';
      if (typeof op.estimatedSecondsRemaining === 'number' && op.estimatedSecondsRemaining > 0) {
        const m = Math.floor(op.estimatedSecondsRemaining / 60);
        const s = op.estimatedSecondsRemaining % 60;
        timerStr = m > 0 ? `осталось ~${m} мин ${s} с` : `осталось ~${s} с`;
      } else if (op.estimatedTimeRemaining) {
        timerStr = `осталось ${formatEstimatedTime(op.estimatedTimeRemaining)}`;
      }
      actionContent = `
        <div class="restore-progress-container" id="restoreProgress_${safeId}">
          <div class="restore-progress-meta">
            <span class="restore-progress-stage" title="${escapeHtml(stageText)}">${escapeHtml(stageText)}</span>
            <span class="restore-progress-percent">${p}%</span>
          </div>
          <span class="operation-track" aria-hidden="true"></span>
          <span class="restore-progress-timer">${timerStr}</span>
        </div>
      `;
    } else if (!hasRestoreTarget) {
      actionContent = '<span class="restore-unavailable">Недоступно</span>';
    } else {
      const restoredAt = state.restoreHistory.get(opKey.toLowerCase());
      const note = restoredAt && restoreMoscowDay.format(restoredAt) === today
        ? '<span class="restore-history-note" data-restore-history-day="' + escapeHtml(today) +
          '">Восстановлено сегодня · ' + escapeHtml(restoreMoscowTime.format(restoredAt)) + '</span>'
        : '';
      const issue = isFailed || op?.errorMessage
        ? '<button type="button" class="btn btn-ghost restore-btn-failed" data-restore-result="' + escapeHtml(opKey) +
          '">' + (isCompleted ? 'С ошибкой' : op.diskSpaceError ? 'Нет места' : 'Ошибка') + '</button>'
        : '';
      actionContent = '<div class="restore-row-actions"><button type="button" class="btn btn-accent btn-open-restore restore-primary-button" data-index="' +
        idx + '" aria-label="Восстановить базу ' + escapeHtml(b.name) + '">Восстановить…</button>' +
        note + issue + '</div>';
    }

    return `
      <tr>
        <td class="restore-base-name" translate="no" title="${escapeHtml(b.name)}">${escapeHtml(b.name)}</td>
        <td translate="no" title="${escapeHtml(b.cluster || '—')}"><code>${escapeHtml(b.cluster || '—')}</code></td>
        <td>${sql === '—' ? '<span class="dbms-missing">Не получен</span>' : `<code translate="no" title="${escapeHtml(sql)}">${escapeHtml(sql)}</code>`}</td>
        <td>${sqlDbName === '—' ? '<span class="dbms-missing">Не получено</span>' : `<span class="mono" translate="no" title="${escapeHtml(sqlDbName)}">${escapeHtml(sqlDbName)}</span>`}</td>
        <td class="restore-diagnostics-cell">
          ${renderDbmsDiagnosticButton(status, idx, '<span class="dbms-status-ok">Получены из 1С</span>')}
        </td>
        <td class="restore-action-cell">${actionContent}</td>
      </tr>
    `;
  }).join('');

  updateRestoreSortHeaders();
}

const RU_MONTHS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

let pointsByDateMap = new Map();
let currentCalYear = new Date().getFullYear();
let currentCalMonth = new Date().getMonth();
let selectedRestoreDateStr = null;
let selectedRestorePointId = null;

function formatRuDateDisplay(dateStr) {
  if (!dateStr) return '—';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}.${parts[1]}.${parts[0]}`;
  }
  return dateStr;
}

async function loadRestoreSources(targetDbNameToMatch) {
  if (!restoreSourceSelect) return;
  restoreSourceSelect.innerHTML = '<option value="">Загрузка каталогов архива...</option>';

  try {
    if (!state.restoreSources || state.restoreSources.length === 0) {
      const res = await adminFetch('/api/restore/sources');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rawSources = await res.json() || [];
      const sysDbs = new Set([
        'master', 'model', 'msdb', 'tempdb', 'distribution', 'susdb',
        'dbadb', 'dbasqlperformance', 'reportserver', 'reportservertempdb'
      ]);
      state.restoreSources = rawSources.filter(s => {
        const db = (s.database || s.Database || s.databaseName || '').toLowerCase();
        const srv = (s.server || s.Server || s.serverName || '').toUpperCase();
        if (sysDbs.has(db) || db.startsWith('reportserver')) return false;
        if (srv.includes('MANZANA') || srv.includes('CDWH')) return false;
        return true;
      });
    }

    if (state.restoreSources.length === 0) {
      restoreSourceSelect.innerHTML = '<option value="">Каталоги бэкапов не обнаружены</option>';
      return;
    }

    let matchOptionVal = '';
    const cleanTargetName = (targetDbNameToMatch || '').trim().toLowerCase();
    for (const s of state.restoreSources) {
      const { db, value } = restoreSourceParts(s);
      const dbLower = db.toLowerCase();
      if (cleanTargetName && (
        dbLower === cleanTargetName ||
        dbLower.replace(/_dev$/, '') === cleanTargetName.replace(/_dev$/, '') ||
        cleanTargetName.replace(/_dev$/, '') === dbLower
      )) {
        matchOptionVal = value;
        break;
      }
    }

    renderRestoreSourceOptions(restoreSourceSearch ? restoreSourceSearch.value : '', matchOptionVal);

    if (matchOptionVal) {
      await onRestoreSourceChanged();
    }
  } catch (err) {
    restoreSourceSelect.innerHTML = `<option value="">Ошибка загрузки каталогов: ${escapeHtml(err.message)}</option>`;
  }
}

function restoreSourceParts(s) {
  const srv = s.server || s.Server || s.serverName || '';
  const db = s.database || s.Database || s.databaseName || '';
  return { srv, db, value: `${srv}/${db}`, title: s.displayName || s.DisplayName || `${srv} / ${db}` };
}

// Fills the source list filtered by the search text; the selected catalog stays in the list even if filtered out
function renderRestoreSourceOptions(filterText, selectedValue) {
  if (!restoreSourceSelect) return 0;
  const q = (filterText || '').trim().toLowerCase();
  const all = state.restoreSources || [];
  const matches = q
    ? all.filter(s => { const p = restoreSourceParts(s); return `${p.srv} ${p.db}`.toLowerCase().includes(q); })
    : all;

  const selected = selectedValue ? all.find(s => restoreSourceParts(s).value === selectedValue) : null;
  const list = selected && !matches.includes(selected) ? [selected, ...matches] : matches;

  const placeholder = q
    ? (matches.length ? `-- Найдено: ${matches.length} из ${all.length} --` : '-- Ничего не найдено --')
    : `-- Выберите каталог (${all.length}) --`;

  restoreSourceSelect.innerHTML = `<option value="">${placeholder}</option>` + list.map(s => {
    const p = restoreSourceParts(s);
    return `<option value="${escapeHtml(p.value)}">${escapeHtml(p.title)}</option>`;
  }).join('');
  restoreSourceSelect.value = selected ? selectedValue : '';
  return matches.length;
}

const restoreSourceSearch = document.getElementById('restoreSourceSearch');
if (restoreSourceSearch) {
  restoreSourceSearch.addEventListener('input', () => {
    const current = restoreSourceSelect ? restoreSourceSelect.value : '';
    renderRestoreSourceOptions(restoreSourceSearch.value, current);
  });

  // Enter picks the first match: quick keyboard flow "type name -> Enter"
  restoreSourceSearch.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = restoreSourceSearch.value.trim().toLowerCase();
    const first = (state.restoreSources || []).find(s => {
      const p = restoreSourceParts(s);
      return !q || `${p.srv} ${p.db}`.toLowerCase().includes(q);
    });
    if (!first || !restoreSourceSelect) return;
    const value = restoreSourceParts(first).value;
    if (restoreSourceSelect.value === value) return;
    renderRestoreSourceOptions(restoreSourceSearch.value, value);
    await onRestoreSourceChanged();
  });
}

let restoreTimelineSeq = 0;

async function onRestoreSourceChanged() {
  const seq = ++restoreTimelineSeq;
  restorePlanSeq++;
  selectedRestorePointId = null;
  const val = restoreSourceSelect ? restoreSourceSelect.value : '';
  const timelineControls = document.getElementById('restoreTimelineControls');
  const emptyHint = document.getElementById('restorePointEmpty');
  const summaryBox = document.getElementById('restoreSelectedSummary');

  if (!val) {
    if (restoreTimelineLoading) restoreTimelineLoading.style.display = 'none';
    if (btnStartRestore) btnStartRestore.disabled = true;
    if (timelineControls) timelineControls.style.display = 'none';
    if (emptyHint) emptyHint.style.display = 'none';
    if (summaryBox) summaryBox.style.display = 'none';
    selectedRestorePointId = null;
    selectedRestoreDateStr = null;
    pointsByDateMap.clear();
    return;
  }

  const slashIdx = val.indexOf('/');
  if (slashIdx === -1) return;
  const server = val.substring(0, slashIdx);
  const database = val.substring(slashIdx + 1);

  if (restoreTimelineLoading) restoreTimelineLoading.style.display = 'block';
  if (timelineControls) timelineControls.style.display = 'none';
  if (emptyHint) emptyHint.style.display = 'none';
  if (summaryBox) summaryBox.style.display = 'none';
  if (btnStartRestore) btnStartRestore.disabled = true;

  try {
    const res = await adminFetch(`/api/restore/timeline?server=${encodeURIComponent(server)}&database=${encodeURIComponent(database)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const points = await res.json();
    if (seq !== restoreTimelineSeq) return;
    currentTimelinePoints = Array.isArray(points) ? points : [];

    pointsByDateMap = new Map();
    currentTimelinePoints.forEach(p => {
      const dateKey = p.date || (p.backupDate ? p.backupDate.slice(0, 10) : '');
      if (!dateKey) return;
      if (!pointsByDateMap.has(dateKey)) pointsByDateMap.set(dateKey, []);
      pointsByDateMap.get(dateKey).push(p);
    });

    if (pointsByDateMap.size === 0) {
      if (emptyHint) {
        emptyHint.textContent = 'В выбранном каталоге не найдено файлов бэкапов (.bak / .diff / .trn). Проверка содержимого каталога...';
        emptyHint.style.display = 'block';
        showRestoreCatalogDiagnostics(server, database, emptyHint);
      }
      if (timelineControls) timelineControls.style.display = 'none';
      if (btnStartRestore) btnStartRestore.disabled = true;
      return;
    }

    if (timelineControls) timelineControls.style.display = 'grid';

    // Sort dates descending
    const sortedDates = Array.from(pointsByDateMap.keys()).sort().reverse();
    const latestDate = sortedDates[0];

    const [y, m] = latestDate.split('-').map(Number);
    currentCalYear = y;
    currentCalMonth = m - 1; // 0-based month
    selectedRestoreDateStr = latestDate;
    selectedRestorePointId = null;

    renderRestoreCalendar();
    renderRestorePointsForDate(latestDate);
  } catch (err) {
    if (seq === restoreTimelineSeq) showToast(`Ошибка загрузки точек бэкапов: ${err.message}`, 'error');
  } finally {
    if (seq === restoreTimelineSeq && restoreTimelineLoading) restoreTimelineLoading.style.display = 'none';
  }
}

// Explains an empty timeline: what the service account actually sees in the catalog
async function showRestoreCatalogDiagnostics(server, database, target) {
  const requestedFor = `${server}/${database}`;
  try {
    const res = await adminFetch(`/api/restore/diagnose?server=${encodeURIComponent(server)}&database=${encodeURIComponent(database)}`);
    const d = await res.json().catch(() => ({}));
    if (!restoreSourceSelect || restoreSourceSelect.value !== requestedFor) return;
    if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);

    const lines = [];
    lines.push(`<div>В выбранном каталоге не найдено файлов бэкапов (.bak / .diff / .trn).</div>`);
    lines.push(`<div style="margin-top: 6px; color: var(--color-warm-granite);">Каталог: <code>${escapeHtml(d.path)}</code><br>Учётная запись службы: <code>${escapeHtml(d.account)}</code></div>`);

    if (!d.exists) {
      lines.push(`<div style="margin-top: 6px;">${escapeHtml(d.error || 'Каталог недоступен')}</div>`);
    } else {
      const ext = Object.entries(d.extensions || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join(', ');
      lines.push(`<div style="margin-top: 6px;">Файлов всего: ${d.totalFiles}${ext ? ` (${escapeHtml(ext)})` : ''}. Поиск ведётся на глубину ${d.searchDepth} уровня.</div>`);
      if ((d.subDirectories || []).length) {
        lines.push(`<div style="margin-top: 4px;">Подкаталоги: <code>${d.subDirectories.map(escapeHtml).join('</code>, <code>')}</code></div>`);
      }
      if ((d.sampleFiles || []).length) {
        lines.push(`<div style="margin-top: 4px;">Примеры файлов: <code>${d.sampleFiles.map(escapeHtml).join('</code>, <code>')}</code></div>`);
      }
      if ((d.accessErrors || []).length) {
        lines.push(`<div style="margin-top: 4px;">Нет доступа: ${d.accessErrors.map(escapeHtml).join('; ')}</div>`);
      }
    }
    target.innerHTML = lines.join('');
  } catch (err) {
    if (restoreSourceSelect && restoreSourceSelect.value === requestedFor) {
      target.textContent = `В выбранном каталоге не найдено файлов бэкапов. Диагностика не удалась: ${err.message}`;
    }
  }
}

function renderRestoreCalendar() {
  const calMonthLabel = document.getElementById('calMonthLabel');
  const calDaysGrid = document.getElementById('calDaysGrid');
  if (!calMonthLabel || !calDaysGrid) return;

  calMonthLabel.textContent = `${RU_MONTHS[currentCalMonth]} ${currentCalYear}`;

  const daysInMonth = new Date(currentCalYear, currentCalMonth + 1, 0).getDate();
  const firstDayOfWeek = (new Date(currentCalYear, currentCalMonth, 1).getDay() + 6) % 7; // Mon=0, Sun=6
  const daysInPrevMonth = new Date(currentCalYear, currentCalMonth, 0).getDate();

  let html = '';

  // Previous month trailing days
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const d = daysInPrevMonth - i;
    html += `<div class="cal-day-cell other-month">${d}</div>`;
  }

  // Current month days
  for (let day = 1; day <= daysInMonth; day++) {
    const mStr = String(currentCalMonth + 1).padStart(2, '0');
    const dStr = String(day).padStart(2, '0');
    const dateKey = `${currentCalYear}-${mStr}-${dStr}`;
    const hasBackups = pointsByDateMap.has(dateKey) && pointsByDateMap.get(dateKey).length > 0;
    const isSelected = dateKey === selectedRestoreDateStr;

    let cellClasses = 'cal-day-cell';
    if (hasBackups) cellClasses += ' has-backups';
    if (isSelected) cellClasses += ' selected';

    const dotHtml = hasBackups ? '<span class="cal-day-dot"></span>' : '';
    const clickAttr = hasBackups ? `data-date="${dateKey}"` : '';

    html += `<button type="button" class="${cellClasses}" ${clickAttr} title="${hasBackups ? `${dateKey}: ${pointsByDateMap.get(dateKey).length} точ.` : ''}">${day}${dotHtml}</button>`;
  }

  // Next month leading days to complete full grid row
  const totalRendered = firstDayOfWeek + daysInMonth;
  const remaining = (7 - (totalRendered % 7)) % 7;
  for (let d = 1; d <= remaining; d++) {
    html += `<div class="cal-day-cell other-month">${d}</div>`;
  }

  calDaysGrid.innerHTML = html;
}

function selectRestoreDate(dateKey) {
  selectedRestoreDateStr = dateKey;
  renderRestoreCalendar();
  renderRestorePointsForDate(dateKey);
}

function renderRestorePointsForDate(dateKey) {
  const pointsDateTitle = document.getElementById('restorePointsDateTitle');
  const pointsCount = document.getElementById('restorePointsCount');
  const pointsList = document.getElementById('restorePointsList');
  if (!pointsList) return;

  const points = pointsByDateMap.get(dateKey) || [];

  if (pointsDateTitle) {
    pointsDateTitle.textContent = `Точки на ${formatRuDateDisplay(dateKey)}`;
  }
  if (pointsCount) {
    pointsCount.textContent = `${points.length} точ.`;
  }

  if (points.length === 0) {
    pointsList.innerHTML = '<div class="restore-empty-hint">На эту дату нет бэкапов</div>';
    selectedRestorePointId = null;
    updateSelectedPointSummary(null);
    if (btnStartRestore) btnStartRestore.disabled = true;
    return;
  }

  // Check if current selected point exists on this date, else pick first (latest)
  let activePoint = points.find(p => p.id === selectedRestorePointId);
  if (!activePoint) {
    activePoint = points[0];
    selectedRestorePointId = activePoint.id;
  }

  pointsList.innerHTML = points.map(p => {
    const isSelected = p.id === selectedRestorePointId;
    const typeStr = (p.type || '').toString().toLowerCase();
    const isFull = typeStr.includes('full') || p.type === 0;
    const isDiff = typeStr.includes('diff') || p.type === 1;
    const typeClass = isFull ? 'point-type-full' : (isDiff ? 'point-type-diff' : 'point-type-log');
    const typeLabel = isFull ? 'FULL' : (isDiff ? 'DIFF' : 'LOG');

    return `
      <button type="button" class="restore-point-card ${isSelected ? 'selected' : ''}" data-point-id="${escapeHtml(p.id)}" aria-pressed="${isSelected}">
        <span class="point-card-left">
          <span class="point-time-val">${escapeHtml(p.time || '--:--:--')}</span>
          <span class="point-type-badge ${typeClass}">${typeLabel}</span>
        </span>
        <span class="point-size-val">${escapeHtml(p.sizeDisplay || '')}</span>
      </button>
    `;
  }).join('');

  updateSelectedPointSummary(activePoint);
  if (btnStartRestore) btnStartRestore.disabled = false;
}

function updateSelectedPointSummary(point) {
  const summaryBox = document.getElementById('restoreSelectedSummary');
  const summaryTime = document.getElementById('summaryPointTime');
  const summaryBadge = document.getElementById('summaryPointBadge');

  if (!summaryBox) return;

  if (!point) {
    summaryBox.style.display = 'none';
    return;
  }

  summaryBox.style.display = 'block';
  if (summaryTime) {
    summaryTime.textContent = `${formatRuDateDisplay(selectedRestoreDateStr)}, ${point.time || ''}`;
  }

  const kind = restorePointKind(point.type);
  if (summaryBadge) {
    summaryBadge.className = 'summary-badge ' + kind.cls;
    summaryBadge.textContent = kind.label;
  }

  loadRestorePlan(point);
}

function restorePointKind(type) {
  const t = (type ?? '').toString().toLowerCase();
  if (t.includes('full') || type === 0) return { cls: 'point-type-full', short: 'FULL', label: 'по полному бэкапу' };
  if (t.includes('diff') || type === 1) return { cls: 'point-type-diff', short: 'DIFF', label: 'по разностному бэкапу' };
  return { cls: 'point-type-log', short: 'LOG', label: 'по журналу транзакций' };
}

let restorePlanSeq = 0;

// Shows which backups will actually be applied for the selected point (same planner as the restore itself)
async function loadRestorePlan(point) {
  const stepsBox = document.getElementById('restorePlanSteps');
  const sourceVal = restoreSourceSelect ? restoreSourceSelect.value : '';
  const slashIdx = sourceVal.indexOf('/');
  if (!stepsBox || slashIdx === -1) return;

  const seq = ++restorePlanSeq;
  stepsBox.innerHTML = '<div style="color: var(--color-warm-granite); font-size: 11px;"><span class="operation-track operation-track-inline" aria-hidden="true"></span> Расчёт цепочки бэкапов...</div>';

  try {
    const qs = new URLSearchParams({
      server: sourceVal.substring(0, slashIdx),
      database: sourceVal.substring(slashIdx + 1),
      pointId: point.id
    });
    const res = await adminFetch(`/api/restore/plan?${qs}`);
    const plan = await res.json().catch(() => ({}));
    if (seq !== restorePlanSeq) return;
    if (!res.ok) throw new Error(plan.error || `HTTP ${res.status}`);

    if (plan.error) {
      stepsBox.innerHTML = `<div class="restore-plan-error">${escapeHtml(plan.error)}</div>`;
      if (btnStartRestore) btnStartRestore.disabled = true;
      return;
    }

    const titles = {
      FULL: 'Полный бэкап',
      DIFF: 'Разностный бэкап — изменения с момента полного',
      LOG: 'Журналы транзакций — изменения до выбранной точки'
    };

    const rows = (plan.steps || []).map((s, i) => {
      const kind = restorePointKind(s.type);
      const when = s.from === s.to ? s.from : `${s.from} → ${s.to}`;
      const count = kind.short === 'LOG' ? ` · ${s.backupCount} шт.` : '';
      return `
        <div class="restore-plan-step" title="${escapeHtml(titles[kind.short])}">
          <span class="restore-plan-step-num">${i + 1}.</span>
          <span class="point-type-badge ${kind.cls}" style="text-align: center;">${kind.short}</span>
          <span class="restore-plan-step-when">${escapeHtml(when)}${count}</span>
          <span class="restore-plan-step-size">${escapeHtml(s.sizeDisplay)}</span>
        </div>
      `;
    }).join('');

    stepsBox.innerHTML = `
      ${rows}
      <div class="restore-plan-total">
        <span>Будет применено: ${(plan.steps || []).length} шаг(а), файлов: ${plan.totalFiles}, объём: ${escapeHtml(plan.totalDisplay)}</span>
        <span>Цепочка проверяется по LSN перед запуском</span>
      </div>
    `;
  } catch (err) {
    if (seq !== restorePlanSeq) return;
    stepsBox.innerHTML = `<div class="restore-plan-error">Не удалось рассчитать план: ${escapeHtml(err.message)}</div>`;
  }
}

function openRestoreModal(name, cluster, sql, sqlDbName) {
  currentRestoreTarget = { name, cluster, sql, sqlDbName };
  if (restoreSourceSearch) restoreSourceSearch.value = '';
  if (restoreTargetDbName) {
    restoreTargetDbName.textContent = name;
    restoreTargetDbName.title = name;
  }
  if (restoreTargetServer) restoreTargetServer.textContent = sql || '—';
  if (restoreTargetCluster) restoreTargetCluster.textContent = cluster || '—';
  if (btnStartRestore) {
    btnStartRestore.disabled = true;
    btnStartRestore.textContent = 'Начать восстановление';
  }
  const emptyHint = document.getElementById('restorePointEmpty');
  const timelineControls = document.getElementById('restoreTimelineControls');
  const summaryBox = document.getElementById('restoreSelectedSummary');

  if (emptyHint) emptyHint.style.display = 'none';
  if (timelineControls) timelineControls.style.display = 'none';
  if (summaryBox) summaryBox.style.display = 'none';

  if (restoreModal) {
    restoreModal.classList.add('open');
    restoreModal.style.display = 'flex';
  }

  loadRestoreSources(sqlDbName || name);
}

function closeRestoreModal() {
  restoreTimelineSeq++;
  restorePlanSeq++;
  if (restoreModal) {
    restoreModal.classList.remove('open');
    restoreModal.style.display = 'none';
  }
  currentRestoreTarget = null;
  currentTimelinePoints = [];
  pointsByDateMap.clear();
  selectedRestoreDateStr = null;
  selectedRestorePointId = null;
}

async function startRestoreExecution() {
  if (!currentRestoreTarget || !btnStartRestore) return;
  const sourceVal = restoreSourceSelect ? restoreSourceSelect.value : '';
  if (!sourceVal) return;
  const slashIdx = sourceVal.indexOf('/');
  if (slashIdx === -1) return;
  const srcServer = sourceVal.substring(0, slashIdx);
  const srcDb = sourceVal.substring(slashIdx + 1);
  const pointId = selectedRestorePointId;
  if (!pointId) {
    showToast('Пожалуйста, выберите точку восстановления на календаре.', 'warning');
    return;
  }

  const target = currentRestoreTarget;
  const payload = {
    targetServer: currentRestoreTarget.sql,
    targetDatabase: currentRestoreTarget.sqlDbName,
    sourceServer: srcServer,
    sourceDatabase: srcDb,
    pointId
  };

  await requestAdminAccess(`Подтверждение восстановления базы «${target.name}»`, operation => {
    const opKey = `${target.sql}:${target.sqlDbName}`;
    state.activeRestoreOperations.set(opKey, operation);
    pollRestoreOperation(operation.operationId, opKey);
    closeRestoreModal();
    renderRestoreTable();
    showToast(`Восстановление базы ${target.name} запущено`, 'success');
  }, btnStartRestore, {
    fresh: true,
    confirm: credentials => fetchWithin('/api/restore/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restore: payload, credentials })
    }, 25000)
  });
}

const restoreResultDialog = document.getElementById('restoreResultDialog');
const dbmsDiagnosticDialog = document.getElementById('dbmsDiagnosticDialog');

function showDbmsDiagnostic(item, status = restoreMetadataStatus(item)) {
  const [reason, ...details] = status.split(/\r?\n/);
  document.getElementById('dbmsDiagnosticTarget').textContent = `${item.name} · ${item.cluster}`;
  document.getElementById('dbmsDiagnosticReason').textContent = reason;
  const technical = document.getElementById('dbmsDiagnosticTechnical');
  technical.textContent = details.join('\n').trim();
  technical.hidden = !technical.textContent;
  document.getElementById('dbmsDiagnosticHint').hidden = !status.startsWith(dbmsAccessDenied);
  if (!dbmsDiagnosticDialog.open) dbmsDiagnosticDialog.showModal();
}

function fillResultList(element, lines) {
  element.replaceChildren(...lines.map(line => {
    const item = document.createElement('li');
    item.textContent = line;
    return item;
  }));
  element.hidden = lines.length === 0;
}

function showRestoreResult(op) {
  const lines = (op.errorMessage || '').split('\n').map(line => line.trim()).filter(Boolean);
  const headline = lines[0] || '';
  const shortages = op.spaceShortages || [];
  const joined = lines.join(' ');
  const diskSpace = shortages.length > 0 || op.diskSpaceError || /не хватает места|недостаточно (?:свободного )?места|закончилось место|\bSQL 3257\b/i.test(joined);
  // Older audit records stored the recovery report as lines in errorMessage.
  const report = [...(op.restoreDetails || []), ...lines.slice(1)];
  const actions = op.recoveryActions ?? report.filter(line =>
    /^(Восстановлены права на «|База возвращена в ONLINE\.$)/.test(line));
  const dbState = op.databaseStateAfterFailure ||
    report.find(line => line.startsWith('Состояние базы после сбоя: '))?.split(': ')[1]?.replace(/\.$/, '') ||
    (actions.includes('База возвращена в ONLINE.') ? 'ONLINE' : null);
  const online = dbState === 'ONLINE';
  const paths = op.accessDeniedPaths ?? report.filter(line => line.startsWith('Нет доступа к пути: ')).map(line => line.slice('Нет доступа к пути: '.length));
  const repaired = paths.length > 0 && paths.every(path => actions.some(action =>
    action.toLowerCase().startsWith(`восстановлены права на «${path.toLowerCase()}»`)));
  const accessDenied = op.accessDeniedPaths != null || /отказ(?:ала)? в доступе|access is denied|ошибка 5\)/i.test(headline);
  const legacyAccount = headline.match(/Учётная запись службы SQL Server: (.+?)\. Проверьте/)?.[1];
  const summary = headline.startsWith('SQL Server получил отказ в доступе')
    ? `Windows отказала службе SQL Server${legacyAccount ? ' (' + legacyAccount + ')' : ''} в доступе к ${paths[0] ? '«' + paths[0] + '»' : 'файлу или папке'} (ошибка 5).`
    : headline;
  const completed = restoreCompleted(op);
  document.getElementById('restoreResultTitle').textContent = diskSpace ? 'Недостаточно места'
    : completed ? 'Восстановление завершено с ошибкой' : 'Восстановление не удалось';
  document.getElementById('restoreResultTarget').textContent = [op.targetDatabase, op.targetServer].filter(Boolean).join(' · ');
  document.getElementById('restoreResultSummary').textContent = diskSpace
    ? (/осталась без изменений|не отключалась/i.test(headline)
      ? 'На сервере не хватило места. База осталась без изменений.'
      : 'На сервере не хватило места. Восстановление прервано.')
    : completed ? 'База восстановлена. Завершающий шаг операции не удался.'
      : summary || 'Служба не передала причину сбоя.';

  const stateNote = document.getElementById('restoreResultState');
  stateNote.replaceChildren();
  stateNote.hidden = true;
  stateNote.classList.remove('is-online', 'is-warning');
  if (!completed && dbState) {
    stateNote.hidden = false;
    stateNote.classList.add(online ? 'is-online' : 'is-warning');
    const title = document.createElement('strong');
    title.textContent = online ? 'База доступна (ONLINE)' : `Состояние базы — ${dbState}`;
    stateNote.appendChild(title);
    if (online && accessDenied) {
      const note = document.createElement('span');
      note.textContent = repaired
        ? 'Приложение исправило права на файл и вернуло базу в рабочее состояние. Восстановление из бэкапа не завершено.'
        : 'Восстановление из бэкапа не завершено.';
      stateNote.appendChild(note);
    }
  }

  const nextStep = document.getElementById('restoreResultNextStep');
  const nextStepText = completed ? ''
    : ((dbState && !online) || report.some(line => line.startsWith('Не удалось подтвердить состояние базы'))) ? 'Проверьте состояние базы в SQL Server перед повторным восстановлением.'
    : diskSpace ? 'Освободите или добавьте место на дисках из списка и повторите восстановление.'
    : accessDenied && repaired && online ? 'Повторите восстановление. Если ошибка повторится, проверьте права службы на папку и файл.'
    : accessDenied ? 'Проверьте права службы SQL Server на папку и файл, затем повторите восстановление.'
    : '';
  nextStep.textContent = nextStepText;
  nextStep.hidden = !nextStepText;

  fillShortagesList(document.getElementById('restoreResultShortages'), shortages);
  const disclosure = document.getElementById('restoreResultTechnical');
  const stage = op.failedStage ? 'Этап: ' + op.failedStage : '';
  const detailsText = [...new Set([stage, ...report, ...actions, ...(completed || diskSpace ? [headline] : [])].filter(Boolean))]
    .filter(line => !shortages.includes(line) && (completed || diskSpace || line !== headline));
  disclosure.hidden = detailsText.length === 0;
  disclosure.open = !disclosure.hidden && diskSpace && shortages.length === 0;
  fillResultList(document.getElementById('restoreResultDetails'), detailsText);
  restoreResultDialog.querySelector('.restore-result-body').scrollTop = 0;
  if (!restoreResultDialog.open) restoreResultDialog.showModal();
}

function fillShortagesList(element, lines) {
  element.replaceChildren(...lines.map(line => {
    const item = document.createElement('li');
    const sep = line.indexOf(' — ');
    if (sep > 0) {
      const drive = document.createElement('strong');
      drive.textContent = line.slice(0, sep);
      item.append(drive, line.slice(sep));
    } else {
      item.textContent = line;
    }
    return item;
  }));
  element.hidden = lines.length === 0;
}

auditTableBody?.addEventListener('click', event => {
  const button = event.target.closest('[data-audit-result]');
  const entry = button && state.auditList.find(item => String(item.id) === button.dataset.auditResult);
  if (!entry) return;
  const status = auditStatus(entry);
  if (entry.action === 'RESTORE_DATABASE' && ['failed', 'warning'].includes(status.tone)) {
    showRestoreResult({
      targetDatabase: entry.serviceName,
      targetServer: entry.host,
      errorMessage: entry.errorMessage,
      accessDeniedPaths: entry.accessDeniedPaths,
      databaseStateAfterFailure: entry.databaseStateAfterFailure,
      recoveryActions: entry.recoveryActions,
      spaceShortages: entry.spaceShortages,
      status: status.tone === 'warning' ? 'Completed' : 'Failed'
    });
    return;
  }
  const dialog = document.getElementById('auditResultDialog');
  document.getElementById('auditResultTitle').textContent = auditActionLabel(entry);
  document.getElementById('auditResultTarget').textContent =
    [entry.displayName || entry.serviceName, entry.host, entry.timestampLocal].filter(Boolean).join(' · ');
  document.getElementById('auditResultMessage').textContent = entry.errorMessage || status.label;
  dialog.showModal();
});

function pollRestoreOperation(operationId, opKey) {
  if (restorePollingTimers.has(operationId)) {
    clearInterval(restorePollingTimers.get(operationId));
  }

  let pending = false;
  const timer = setInterval(async () => {
    if (pending) return;
    pending = true;
    try {
      const res = await adminFetch(`/api/restore/status/${encodeURIComponent(operationId)}`);
      if (restorePollingTimers.get(operationId) !== timer) return;
      if (!res.ok) {
        clearInterval(timer);
        restorePollingTimers.delete(operationId);
        return;
      }
      const op = await res.json();
      if (restorePollingTimers.get(operationId) !== timer) return;
      state.activeRestoreOperations.set(opKey, op);

      const isCompleted = restoreCompleted(op);
      if (isCompleted) rememberRestore(op.targetServer, op.targetDatabase, op.endTime);
      const isFailed = op.status === 'Failed' || op.status === 3 || op.status === 'FAILED';

      const safeId = opKey.replace(/[^a-zA-Z0-9_-]/g, '_');
      const progContainer = document.getElementById(`restoreProgress_${safeId}`);
      if (progContainer) {
        const stage = progContainer.querySelector('.restore-progress-stage');
        const percent = progContainer.querySelector('.restore-progress-percent');
        const timerEl = progContainer.querySelector('.restore-progress-timer');
        const p = Math.max(5, Math.min(100, Math.round(op.percentComplete || 0)));
        if (stage) {
          stage.textContent = op.stage || op.currentStage || 'Восстановление…';
          stage.title = stage.textContent;
        }
        if (percent) percent.textContent = `${p}%`;
        if (timerEl) {
          if (typeof op.estimatedSecondsRemaining === 'number' && op.estimatedSecondsRemaining > 0) {
            const m = Math.floor(op.estimatedSecondsRemaining / 60);
            const s = op.estimatedSecondsRemaining % 60;
            timerEl.textContent = m > 0 ? `осталось ~${m} мин ${s} с` : `осталось ~${s} с`;
          } else if (op.estimatedTimeRemaining) {
            timerEl.textContent = `осталось ${formatEstimatedTime(op.estimatedTimeRemaining)}`;
          } else {
            timerEl.textContent = 'осталось: оценка';
          }
        }
      } else if (!isCompleted && !isFailed && state.activeView === 'restore') {
        renderRestoreTable();
      }

      if (isCompleted) {
        clearInterval(timer);
        restorePollingTimers.delete(operationId);
        showToast(op.errorMessage ? 'База восстановлена. Завершающий шаг операции не удался.' : `База ${op.targetDatabase} успешно восстановлена`, op.errorMessage ? 'error' : 'success');
        renderRestoreTable();
      } else if (isFailed) {
        clearInterval(timer);
        restorePollingTimers.delete(operationId);
        renderRestoreTable();
        if (state.activeView === 'restore' && !document.querySelector('dialog[open]') && !modalStack.length) {
          showRestoreResult(op);
        } else {
          showToast(op.diskSpaceError ? 'Не хватает места для восстановления базы.' : `Ошибка восстановления базы ${op.targetDatabase}`, 'error');
        }
      }
    } catch {
      // transient network error, keep polling
    } finally {
      pending = false;
    }
  }, 2000);

  restorePollingTimers.set(operationId, timer);
}

filesTableBody.addEventListener('click', (event) => {
  const diagnostic = event.target.closest('[data-dbms-diagnostic]');
  if (!diagnostic) return;
  const item = state.fileItems[Number(diagnostic.dataset.dbmsDiagnostic)];
  if (item?.metadataStatus) showDbmsDiagnostic(item, item.metadataStatus);
});

// Event Listeners for Restore View
if (restoreTableBody) {
  restoreTableBody.addEventListener('click', (e) => {
    const diagnostic = e.target.closest('[data-dbms-diagnostic]');
    if (diagnostic) {
      const item = filterRestore()[Number(diagnostic.dataset.dbmsDiagnostic)];
      if (item) showDbmsDiagnostic(item);
      return;
    }
    const result = e.target.closest('[data-restore-result]');
    if (result) {
      const op = state.activeRestoreOperations.get(result.dataset.restoreResult);
      if (op) showRestoreResult(op);
      return;
    }
    const btn = e.target.closest('.btn-open-restore');
    if (!btn) return;
    const idx = parseInt(btn.dataset.index, 10);
    const list = filterRestore();
    const item = list[idx];
    if (item) {
      openRestoreModal(item.name, item.cluster, item.sql, item.sqlDbName);
    }
  });
}


document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && restoreModal && restoreModal.classList.contains('open')) {
    closeRestoreModal();
  }
});

if (restoreModalClose) restoreModalClose.addEventListener('click', closeRestoreModal);
if (btnCancelRestore) btnCancelRestore.addEventListener('click', closeRestoreModal);
if (restoreSourceSelect) restoreSourceSelect.addEventListener('change', onRestoreSourceChanged);

const calPrevBtn = document.getElementById('calPrevMonth');
if (calPrevBtn) {
  calPrevBtn.addEventListener('click', () => {
    if (currentCalMonth === 0) {
      currentCalMonth = 11;
      currentCalYear--;
    } else {
      currentCalMonth--;
    }
    renderRestoreCalendar();
  });
}

const calNextBtn = document.getElementById('calNextMonth');
if (calNextBtn) {
  calNextBtn.addEventListener('click', () => {
    if (currentCalMonth === 11) {
      currentCalMonth = 0;
      currentCalYear++;
    } else {
      currentCalMonth++;
    }
    renderRestoreCalendar();
  });
}

const calDaysGrid = document.getElementById('calDaysGrid');
if (calDaysGrid) {
  calDaysGrid.addEventListener('click', (e) => {
    const dayBtn = e.target.closest('.cal-day-cell.has-backups');
    if (!dayBtn) return;
    const dateKey = dayBtn.dataset.date;
    if (dateKey) selectRestoreDate(dateKey);
  });
}

const restorePointsList = document.getElementById('restorePointsList');
if (restorePointsList) {
  restorePointsList.addEventListener('click', (e) => {
    if (hasActiveTextSelection()) return;
    const card = e.target.closest('.restore-point-card');
    if (!card) return;
    const pointId = card.dataset.pointId;
    const points = pointsByDateMap.get(selectedRestoreDateStr) || [];
    const pt = points.find(p => p.id === pointId);
    if (pt) {
      selectedRestorePointId = pt.id;
      restorePointsList.querySelectorAll('.restore-point-card').forEach(c => {
        const selected = c.dataset.pointId === pt.id;
        c.classList.toggle('selected', selected);
        c.setAttribute('aria-pressed', String(selected));
      });
      updateSelectedPointSummary(pt);
      if (btnStartRestore) btnStartRestore.disabled = false;
    }
  });
}

if (btnStartRestore) btnStartRestore.addEventListener('click', startRestoreExecution);
restoreSearchInput.addEventListener('input', renderRestoreTable);
restoreIssuesOnly.addEventListener('change', renderRestoreTable);
if (btnRefreshRestore) {
  btnRefreshRestore.addEventListener('click', () => {
    loadRestoreData(true);
  });
}

document.querySelectorAll('th.sortable-restore').forEach(th => {
  th.querySelector('.sort-header-button').addEventListener('click', () => {
    if (isColumnResizing) return;
    const field = th.dataset.sort;
    if (state.restoreSortBy === field) {
      state.restoreSortDir = state.restoreSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.restoreSortBy = field;
      state.restoreSortDir = 'asc';
    }
    renderRestoreTable();
  });
});

window.openRestoreModal = openRestoreModal;
window.closeRestoreModal = closeRestoreModal;



// ==========================================
// Same-value highlight across all tables
// ==========================================
// Hovering a cell highlights cells with the same value in the same column of the same table
// (platform version, cluster, SQL server...). One delegated listener serves every table,
// including modal tables and tables that are re-rendered.
(function initSameValueHighlight() {
  const CELL_CLASS = 'hl-same-cell';
  const MAX_ROWS = 5000;
  let active = null;

  function cellValue(td) {
    const raw = td.dataset && td.dataset.hl !== undefined ? td.dataset.hl : td.textContent;
    return (raw || '').replace(/\s+/g, ' ').trim();
  }

  function clearHighlight() {
    if (!active) return;
    active.cells.forEach(c => {
      c.classList.remove(CELL_CLASS);
    });
    active = null;
  }

  function isIgnoredCell(td, value) {
    if (!value || value === '—' || value === '-' || value === 'Неизвестно' || value === 'Отсутствует') return true;
    if (td.hasAttribute('colspan')) return true;
    // action / selection cells: buttons and checkboxes would light up every row
    if (td.querySelector('button, input, select, .badge-prod, .badge-dev, .dbms-missing') || td.classList.contains('restore-diagnostics-cell')) return true;
    const tr = td.parentElement;
    return !tr || tr.classList.contains('no-hover');
  }

  document.addEventListener('mouseover', (e) => {
    const td = e.target && e.target.closest ? e.target.closest('td') : null;
    const tbody = td ? td.closest('tbody') : null;
    if (!td || !tbody) {
      clearHighlight();
      return;
    }

    const table = td.closest('table');
    const col = td.cellIndex;
    const value = cellValue(td);
    if (active && active.table === table && active.col === col && active.value === value) return;

    clearHighlight();
    if (isIgnoredCell(td, value)) return;

    const rows = tbody.rows;
    if (rows.length > MAX_ROWS) return;

    const matches = [];
    for (const row of rows) {
      const c = row.cells[col];
      if (c && !c.hasAttribute('colspan') && cellValue(c) === value) matches.push(c);
    }
    // Only the hovered cell itself: nothing to relate
    if (matches.length < 2) return;

    matches.forEach(c => {
      c.classList.add(CELL_CLASS);
    });
    active = { table, col, value, cells: matches };
  });

  // Leaving the window must not leave rows lit
  document.addEventListener('mouseleave', clearHighlight);
})();

readAdminIdentity();

const densityButton = document.getElementById('tableDensity');
function setCompactRows(compact) {
  document.documentElement.classList.toggle('compact-rows', compact);
  densityButton.setAttribute('aria-pressed', String(compact));
}
try { setCompactRows(localStorage.getItem('compactRows') === '1'); } catch { /* Storage disabled */ }
densityButton.addEventListener('click', () => {
  const compact = !document.documentElement.classList.contains('compact-rows');
  setCompactRows(compact);
  try { localStorage.setItem('compactRows', compact ? '1' : '0'); } catch { /* Session only */ }
});

document.addEventListener('keydown', event => {
  if (event.key !== '/' || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
      event.isComposing || event.target.isContentEditable || event.target.closest('input, textarea, select') ||
      modalStack.length || document.querySelector('dialog[open], :popover-open, .multiselect-dropdown.open')) return;
  const search = [...document.querySelectorAll('.toolbar-strip .search-input')]
    .find(input => input.getClientRects().length && !input.disabled);
  if (search) {
    event.preventDefault();
    search.focus();
    search.select();
  }
});
