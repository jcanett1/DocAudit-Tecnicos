// ============================================================
//  stats.js  –  Módulo de Estadísticas para DocAudit-Tecnicos
// ============================================================

class StatsModule {
    constructor(apiInstance) {
        this.api = apiInstance;
        this.charts = {};   // Instancias de Chart.js activas
        this.data = [];     // Datos cargados
        this.allData = [];  // Datos base antes de aplicar los filtros locales
        this.statsLoadStarted = false;
        this.cellDetail = null;  // Celda seleccionada para el detalle de operadores
        this.isLoadingStats = false;

        // Campos de error con sus etiquetas legibles
        this.ERROR_FIELDS = [
            'components_error', 'tipping_error', 'hosel_setting_error',
            'shaft_stepping_error', 'wood_putter_weights_error', 'club_length_error',
            'shaft_alignment_error', 'ferrules_error', 'loft_error', 'lie_error',
            'grip_alignment_error', 'grip_length_error', 'wraps_error',
            'swing_weight_error', 'cleanliness_error', 'boxing_error'
        ];

        this.ERROR_LABELS = {
            components_error:         'Components',
            tipping_error:            'Tipping',
            hosel_setting_error:      'Hosel Setting',
            shaft_stepping_error:     'Shaft Stepping',
            wood_putter_weights_error:'Wood/Putter Weights',
            club_length_error:        'Club Length',
            shaft_alignment_error:    'Shaft Alignment',
            ferrules_error:           'Ferrules',
            loft_error:               'Loft',
            lie_error:                'Lie',
            grip_alignment_error:     'Grip Alignment',
            grip_length_error:        'Grip Length',
            wraps_error:              'Wraps',
            swing_weight_error:       'Swing Weight',
            cleanliness_error:        'Cleanliness',
            boxing_error:             'Boxing'
        };

        this.populateErrorTypeFilter();
        this.bindEvents();
        this.setDefaultDates();
    }

    // ── Utilidades de fecha ──────────────────────────────────
    getLocalDateString(date = new Date()) {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }

    formatDateDisplay(dateStr) {
        if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '-';
        const [y, m, d] = dateStr.split('-');
        return `${d}/${m}/${y}`;
    }

    // ── Fechas por defecto (últimos 30 días) ─────────────────
    setDefaultDates() {
        const today = new Date();
        const from = new Date();
        from.setDate(today.getDate() - 29);

        const fromInput = document.getElementById('statsFilterFrom');
        const toInput   = document.getElementById('statsFilterTo');
        if (fromInput) fromInput.value = this.getLocalDateString(from);
        if (toInput)   toInput.value   = this.getLocalDateString(today);
    }

    // ── Eventos ──────────────────────────────────────────────
    bindEvents() {
        document.getElementById('loadStatsBtn')?.addEventListener('click', () => this.loadAndRender());
        document.querySelector('.tab-btn[data-tab="stats"]')?.addEventListener('click', () => {
            if (!this.statsLoadStarted) this.loadAndRender();
        });

        // Seleccionar la celda desde la tarjeta de focos de error
        document.getElementById('statsErrorFocusCards')?.addEventListener('click', event => {
            const trigger = event.target.closest('[data-cell-detail]');
            if (trigger) this.toggleCellDetail(trigger.dataset.cellDetail);
        });

        // Cerrar el detalle de operadores
        document.getElementById('statsCellOperatorsPanel')?.addEventListener('click', event => {
            if (event.target.closest('[data-cell-detail-close]')) this.closeCellDetail();
        });

        // Seleccionar la celda desde la tabla de estadísticas detalladas
        const cellDetailTable = document.getElementById('statsCellDetailTable');
        cellDetailTable?.addEventListener('click', event => {
            const row = event.target.closest('tr[data-cell-detail]');
            if (row) this.toggleCellDetail(row.dataset.cellDetail);
        });
        cellDetailTable?.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            const row = event.target.closest('tr[data-cell-detail]');
            if (row) {
                event.preventDefault();
                this.toggleCellDetail(row.dataset.cellDetail);
            }
        });

        // Al elegir una celda en el filtro, mostrar su detalle de operadores
        document.getElementById('statsFilterCell')?.addEventListener('change', () => {
            if (!this.statsLoadStarted || this.isLoadingStats) return;
            this.loadAndRender();
        });
    }

    // ── Calcular total de errores de un registro ─────────────
    getTotalErrors(audit) {
        return this.ERROR_FIELDS.reduce((sum, f) => sum + (parseInt(audit[f]) || 0), 0);
    }

    normalizeStatsValue(value) {
        return String(value ?? '').trim().toLocaleLowerCase('es');
    }

    escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, character => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[character]);
    }

    getOperatorValues(value) {
        const values = Array.isArray(value)
            ? value
            : String(value ?? '').split(/[,;\r\n]+/);
        return [...new Set(values.map(operator => String(operator ?? '').trim()).filter(Boolean))];
    }

    populateErrorTypeFilter() {
        const select = document.getElementById('statsFilterErrorType');
        if (!select) return;

        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Todos los tipos';
        select.replaceChildren(placeholder);

        this.ERROR_FIELDS.forEach(field => {
            const option = document.createElement('option');
            option.value = field;
            option.textContent = this.ERROR_LABELS[field];
            select.appendChild(option);
        });
    }

    updateStatsFilterOptions(select, placeholderText, values, selectedValue, formatLabel = value => value) {
        if (!select) return;

        const uniqueValues = new Map();
        values.forEach(rawValue => {
            const value = String(rawValue ?? '').trim();
            const key = this.normalizeStatsValue(value);
            if (value && !uniqueValues.has(key)) uniqueValues.set(key, value);
        });

        const selected = String(selectedValue ?? '').trim();
        const selectedKey = this.normalizeStatsValue(selected);
        if (selected && !uniqueValues.has(selectedKey)) uniqueValues.set(selectedKey, selected);

        const sortedValues = [...uniqueValues.values()]
            .sort((first, second) => first.localeCompare(second, 'es', { numeric: true, sensitivity: 'base' }));
        const options = [document.createElement('option')];
        options[0].value = '';
        options[0].textContent = placeholderText;

        sortedValues.forEach(value => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = formatLabel(value);
            options.push(option);
        });

        select.replaceChildren(...options);
        select.value = sortedValues.find(value => this.normalizeStatsValue(value) === selectedKey) || '';
    }

    populateStatsFilterOptions(data, selectedCell, selectedOperator) {
        const cellSelect = document.getElementById('statsFilterCell');
        const operatorSelect = document.getElementById('statsFilterOperator');

        this.updateStatsFilterOptions(
            cellSelect,
            'Todas las celdas',
            data.map(audit => audit.build_cell),
            selectedCell,
            value => /^\d+$/.test(value) ? `Celda ${value}` : value
        );
        this.updateStatsFilterOptions(
            operatorSelect,
            'Todos los operadores',
            data.flatMap(audit => this.getOperatorValues(audit.operadores)),
            selectedOperator
        );
    }

    filterStatsData(data, cellValue, operatorValue, errorTypeValue) {
        const cellFilter = this.normalizeStatsValue(cellValue);
        const operatorFilter = this.normalizeStatsValue(operatorValue);
        const errorField = this.ERROR_FIELDS.includes(errorTypeValue) ? errorTypeValue : '';

        return data.filter(audit => {
            if (cellFilter && this.normalizeStatsValue(audit.build_cell) !== cellFilter) return false;
            if (operatorFilter && !this.getOperatorValues(audit.operadores)
                .some(operator => this.normalizeStatsValue(operator) === operatorFilter)) return false;
            if (errorField && (parseInt(audit[errorField], 10) || 0) <= 0) return false;
            return true;
        });
    }

    // ── Cargar datos y renderizar todo ───────────────────────
    async loadAndRender() {
        if (this.isLoadingStats) return;
        this.isLoadingStats = true;
        this.statsLoadStarted = true;
        const fromVal      = document.getElementById('statsFilterFrom')?.value || '';
        const toVal        = document.getElementById('statsFilterTo')?.value   || '';
        const auditorVal   = document.getElementById('statsFilterAuditor')?.value || '';
        const golfTownVal  = document.getElementById('statsFilterGolfTown')?.value || '';
        const pgaVal        = document.getElementById('statsFilterPga')?.value || '';
        const amazonVal     = document.getElementById('statsFilterAmazon')?.value || '';
        const cellVal       = document.getElementById('statsFilterCell')?.value || '';
        const operatorVal   = document.getElementById('statsFilterOperator')?.value || '';
        const errorTypeVal  = document.getElementById('statsFilterErrorType')?.value || '';

        this.showLoading(true);
        this.showContent(false);
        this.showNoData(false);
        if (window.reportsModule) window.reportsModule.enableButtons(false);

        try {
            const params = new URLSearchParams();
            params.append('order', 'audit_date.asc');
            params.append('limit', '5000');
            if (fromVal)    params.append('audit_date', `gte.${fromVal}`);
            if (toVal)      params.append('audit_date', `lte.${toVal}`);
            if (auditorVal) params.append('checked_by', `eq.${auditorVal}`);
            if (golfTownVal === 'true' || golfTownVal === 'false') {
                params.append('golftow', `eq.${golfTownVal}`);
            }
            if (pgaVal === 'true' || pgaVal === 'false') {
                params.append('pga', `eq.${pgaVal}`);
            }
            if (amazonVal === 'true' || amazonVal === 'false') {
                params.append('amazon', `eq.${amazonVal}`);
            }

            const url = `${this.api.supabaseURL}/rest/v1/${this.api.tableName}?${params.toString()}`;
            const response = await fetch(url, {
                headers: {
                    'apikey': this.api.supabaseKey,
                    'Authorization': `Bearer ${this.api.supabaseKey}`,
                    'Content-Type': 'application/json'
                }
            });

            if (!response.ok) throw new Error(`Error HTTP ${response.status}`);
            const rawData = await response.json();
            this.allData = Array.isArray(rawData) ? rawData : [];
            this.populateStatsFilterOptions(this.allData, cellVal, operatorVal);
            this.data = this.filterStatsData(this.allData, cellVal, operatorVal, errorTypeVal);

            if (this.data.length === 0) {
                this.cellDetail = null;
                this.renderCellDetailPanel();
                this.showNoData(true);
                const message = document.querySelector('#statsNoData p');
                if (message) message.textContent = this.allData.length > 0
                    ? 'No se encontraron auditorías con los filtros seleccionados.'
                    : 'No se encontraron auditorías para las fechas y filtros seleccionados.';
                return;
            }

            // Cargar imágenes de auditorías con errores en el período
            const auditIdsWithErrors = this.data
                .filter(a => a.errors_found)
                .map(a => a.id);

            this.imagesData = [];
            if (auditIdsWithErrors.length > 0) {
                try {
                    const idsParam = `(${auditIdsWithErrors.join(',')})`;  
                    const imgUrl = `${this.api.supabaseURL}/rest/v1/dotaudit_images?dotaudit_id=in.${idsParam}&order=created_at.asc&limit=1000`;
                    const imgResp = await fetch(imgUrl, {
                        headers: {
                            'apikey': this.api.supabaseKey,
                            'Authorization': `Bearer ${this.api.supabaseKey}`,
                            'Content-Type': 'application/json'
                        }
                    });
                    if (imgResp.ok) {
                        const imgData = await imgResp.json();
                        this.imagesData = Array.isArray(imgData) ? imgData : [];
                    }
                } catch (imgErr) {
                    console.warn('No se pudieron cargar imágenes:', imgErr);
                    this.imagesData = [];
                }
            }

            // Si el filtro de celda está activo, abrir su detalle de operadores;
            // si ya había una celda abierta, mantenerla mientras siga teniendo datos.
            const filteredCell = String(cellVal ?? '').trim();
            const currentCell = String(this.cellDetail ?? '').trim();
            const cellStillExists = currentCell && this.data.some(audit =>
                this.normalizeStatsValue(this.getCellValue(audit)) === this.normalizeStatsValue(currentCell)
            );
            this.cellDetail = filteredCell || (cellStillExists ? currentCell : null);

            this.renderAll();
            this.showContent(true);
            // Habilitar botones de descarga
            if (window.reportsModule) window.reportsModule.enableButtons(true);

        } catch (err) {
            console.error('Error cargando estadísticas:', err);
            this.statsLoadStarted = false;
            this.showNoData(true);
        } finally {
            this.isLoadingStats = false;
            this.showLoading(false);
        }
    }

    // ── Renderizar todo ──────────────────────────────────────
    renderAll() {
        this.renderSummaryCards();       // incluye indicadores de errores, canales y allowance
        this.renderErrorFocusCards();
        this.renderCellDetailPanel();    // detalle de operadores de la celda seleccionada
        this.renderDailyTable();
        this.renderGolfTownTable();
        this.renderPgaTable();
        this.renderAmazonTable();
        this.renderRepeatedOrders();
        this.renderErrorClassification();
        this.renderTopErrorTypes();
        this.renderPieChart();
        this.renderBarChart();
        this.renderCellChart();
        this.renderCellDetailTable();
        this.renderUserTable();
        this.renderEvidenceGallery();    // ← NUEVA: galería de imágenes de evidencia
    }

    // ── 1. Tarjetas de resumen ───────────────────────────────
    renderSummaryCards() {
        const container = document.getElementById('statsSummaryCards');
        if (!container) return;

        const total       = this.data.length;
        const withErrors  = this.data.filter(a => a.errors_found).length;
        const noErrors    = total - withErrors;
        const pct         = total > 0 ? Math.round((withErrors / total) * 100) : 0;
        const totalGCErr  = this.data.reduce((s, a) => s + (parseInt(a.gc_with_errors) || 0), 0);
        const uniqueDates = new Set(this.data.map(a => a.audit_date).filter(Boolean)).size;
        const totalImages   = (this.imagesData || []).length;
        const golfTownCount = this.data.filter(a => a.golftow === true).length;
        const pgaCount       = this.data.filter(a => a.pga === true).length;
        const amazonCount    = this.data.filter(a => a.amazon === true).length;
        const allowanceCount = this.data.filter(a => a.allowance_found === true).length;
        const allowanceLoftLieCount = this.data.filter(a => a.allowance_found === true && a.allowance_loft_lie === true).length;
        const allowanceSwingWeightCount = this.data.filter(a => a.allowance_found === true && a.allowance_swing_weight === true).length;

        container.innerHTML = `
            <div class="stat-card stat-blue">
                <div class="stat-icon"><i class="fas fa-clipboard-check"></i></div>
                <div class="stat-value">${total}</div>
                <div class="stat-label">Total Registros</div>
            </div>
            <div class="stat-card stat-green">
                <div class="stat-icon"><i class="fas fa-check-circle"></i></div>
                <div class="stat-value">${noErrors}</div>
                <div class="stat-label">Sin Errores</div>
            </div>
            <div class="stat-card stat-red">
                <div class="stat-icon"><i class="fas fa-times-circle"></i></div>
                <div class="stat-value">${withErrors}</div>
                <div class="stat-label">Con Errores</div>
            </div>
            <div class="stat-card stat-orange">
                <div class="stat-icon"><i class="fas fa-percentage"></i></div>
                <div class="stat-value">${pct}%</div>
                <div class="stat-label">% Con Errores</div>
            </div>
            <div class="stat-card stat-purple">
                <div class="stat-icon"><i class="fas fa-golf-ball"></i></div>
                <div class="stat-value">${totalGCErr}</div>
                <div class="stat-label">Total GC con Errores</div>
            </div>
            <div class="stat-card stat-teal">
                <div class="stat-icon"><i class="fas fa-calendar-check"></i></div>
                <div class="stat-value">${uniqueDates}</div>
                <div class="stat-label">Días con Registros</div>
            </div>
            <div class="stat-card stat-img">
                <div class="stat-icon"><i class="fas fa-camera"></i></div>
                <div class="stat-value">${totalImages}</div>
                <div class="stat-label">Imágenes de Evidencia</div>
            </div>
            <div class="stat-card stat-gold">
                <div class="stat-icon"><i class="fas fa-golf-ball"></i></div>
                <div class="stat-value">${golfTownCount}</div>
                <div class="stat-label">Registros GOLF TOWN</div>
            </div>
            <div class="stat-card stat-pga">
                <div class="stat-icon"><i class="fas fa-trophy"></i></div>
                <div class="stat-value">${pgaCount}</div>
                <div class="stat-label">Registros PGA</div>
            </div>
            <div class="stat-card stat-amazon">
                <div class="stat-icon"><i class="fab fa-amazon"></i></div>
                <div class="stat-value">${amazonCount}</div>
                <div class="stat-label">Registros Amazon</div>
            </div>
            <div class="stat-card stat-allowance">
                <div class="stat-icon"><i class="fas fa-ruler-combined"></i></div>
                <div class="stat-value">${allowanceCount}</div>
                <div class="stat-label">Auditorías con TOLERANCIA / ALLOWANCE</div>
            </div>
            <div class="stat-card stat-allowance-loft">
                <div class="stat-icon"><i class="fas fa-ruler-horizontal"></i></div>
                <div class="stat-value">${allowanceLoftLieCount}</div>
                <div class="stat-label">Allowance: Loft &amp; Lie</div>
            </div>
            <div class="stat-card stat-allowance-swing">
                <div class="stat-icon"><i class="fas fa-balance-scale"></i></div>
                <div class="stat-value">${allowanceSwingWeightCount}</div>
                <div class="stat-label">Allowance: Swing Weight</div>
            </div>
        `;
    }

    // ── Utilidades de celdas ─────────────────────────────────
    getCellValue(audit) {
        return String(audit?.build_cell ?? '').trim() || 'Sin celda';
    }

    formatCellLabel(value) {
        const cell = String(value ?? '').trim();
        if (!cell) return 'Sin celda';
        return /^\d+$/.test(cell) ? `Celda ${cell}` : cell;
    }

    getBaseCells() {
        const configured = (typeof CONFIG !== 'undefined' && Array.isArray(CONFIG.BUILD_CELLS))
            ? CONFIG.BUILD_CELLS
            : [];
        const cells = configured.length ? configured : ['5', '6', '10', '11', '15', '16', 'kiteo', 'otras'];
        return cells.map(cell => String(cell).trim()).filter(Boolean);
    }

    // Celdas del catálogo que tienen datos + celdas nuevas encontradas en los registros
    getActiveCellList(statsMap, hasData) {
        const base = this.getBaseCells();
        const active = base.filter(cell => statsMap[cell] && hasData(statsMap[cell]));
        const extras = Object.keys(statsMap)
            .filter(cell => !base.includes(cell) && hasData(statsMap[cell]))
            .sort((first, second) => first.localeCompare(second, 'es', { numeric: true, sensitivity: 'base' }));
        return [...active, ...extras];
    }

    isSelectedCell(cell) {
        return Boolean(this.cellDetail) &&
            this.normalizeStatsValue(this.cellDetail) === this.normalizeStatsValue(cell);
    }

    renderErrorFocusCards() {
        const container = document.getElementById('statsErrorFocusCards');
        if (!container) return;

        const byCell = new Map();
        const byOperator = new Map();
        const byErrorType = new Map();
        const addCount = (group, label, count) => {
            const current = group.get(label) || { total: 0, audits: 0 };
            current.total += count;
            current.audits++;
            group.set(label, current);
        };

        this.data.forEach(audit => {
            const auditTotal = this.getTotalErrors(audit);
            if (auditTotal <= 0) return;

            addCount(byCell, this.getCellValue(audit), auditTotal);
            this.getOperatorValues(audit.operadores).forEach(operator => addCount(byOperator, operator, auditTotal));

            this.ERROR_FIELDS.forEach(field => {
                const count = parseInt(audit[field], 10) || 0;
                if (count > 0) addCount(byErrorType, this.ERROR_LABELS[field], count);
            });
        });

        const getLeader = group => [...group.entries()].sort((first, second) =>
            second[1].total - first[1].total || first[0].localeCompare(second[0], 'es', { sensitivity: 'base' })
        )[0] || null;
        const cellLeader = getLeader(byCell);
        const operatorLeader = getLeader(byOperator);
        const errorLeader = getLeader(byErrorType);
        const buildCard = (icon, title, leader, formatValue = value => value, options = {}) => {
            const value = leader ? formatValue(leader[0]) : 'Sin datos';
            const detail = leader
                ? `${leader[1].total} ${leader[1].total === 1 ? 'error acumulado' : 'errores acumulados'} · ${leader[1].audits} ${leader[1].audits === 1 ? 'auditoría con error' : 'auditorías con error'}`
                : 'Sin errores registrados en la selección actual.';
            const isClickable = Boolean(options.clickable && leader);
            const isActive = isClickable && this.isSelectedCell(leader[0]);
            const tag = isClickable ? 'button' : 'article';
            const attributes = isClickable
                ? ` type="button" data-cell-detail="${this.escapeHtml(leader[0])}" aria-expanded="${isActive}"`
                : '';
            const hint = isClickable
                ? `<span class="error-focus-hint"><i class="fas fa-users" aria-hidden="true"></i> ${isActive ? 'Ocultar operadores' : 'Ver operadores de la celda'}</span>`
                : '';
            return `
                <${tag} class="error-focus-card${isClickable ? ' is-clickable' : ''}${isActive ? ' is-active' : ''}"${attributes}>
                    <span class="error-focus-icon"><i class="fas ${icon}" aria-hidden="true"></i></span>
                    <div class="error-focus-copy">
                        <span class="error-focus-label">${title}</span>
                        <strong class="error-focus-value">${this.escapeHtml(value)}</strong>
                        <span class="error-focus-detail">${detail}</span>
                        ${hint}
                    </div>
                </${tag}>
            `;
        };

        container.innerHTML = [
            buildCard('fa-th', 'Celda con más errores', cellLeader, value => this.formatCellLabel(value), { clickable: true }),
            buildCard('fa-user-cog', 'Operador con más errores', operatorLeader),
            buildCard('fa-bug', 'Tipo de error con más casos', errorLeader)
        ].join('');
    }

    // ── 1.1 Detalle de operadores por celda ──────────────────
    buildCellOperatorBreakdown(cellValue) {
        const cellKey = this.normalizeStatsValue(cellValue);
        const audits = this.data.filter(audit => this.normalizeStatsValue(this.getCellValue(audit)) === cellKey);
        const operators = new Map();
        const operatorsSeen = new Map();

        let totalErrors = 0;
        let auditsWithErrors = 0;
        let gcErrors = 0;
        let auditsWithoutOperator = 0;

        const ensureOperator = name => {
            const key = this.normalizeStatsValue(name);
            if (!operators.has(key)) {
                operators.set(key, { name, errors: 0, audits: 0, gcErrors: 0, types: {} });
            }
            return operators.get(key);
        };

        audits.forEach(audit => {
            const auditTotal = this.getTotalErrors(audit);
            const auditGcErrors = parseInt(audit.gc_with_errors, 10) || 0;
            const operatorNames = this.getOperatorValues(audit.operadores);
            operatorNames.forEach(name => operatorsSeen.set(this.normalizeStatsValue(name), name));

            if (auditTotal <= 0) return;

            auditsWithErrors++;
            totalErrors += auditTotal;
            gcErrors += auditGcErrors;

            const attributedTo = operatorNames.length ? operatorNames : ['Sin operador registrado'];
            if (operatorNames.length === 0) auditsWithoutOperator++;

            attributedTo.forEach(name => {
                const entry = ensureOperator(name);
                entry.errors += auditTotal;
                entry.audits++;
                entry.gcErrors += auditGcErrors;
                this.ERROR_FIELDS.forEach(field => {
                    const count = parseInt(audit[field], 10) || 0;
                    if (count > 0) entry.types[field] = (entry.types[field] || 0) + count;
                });
            });
        });

        const rows = [...operators.values()].map(entry => {
            const types = Object.entries(entry.types)
                .map(([field, count]) => ({ field, label: this.ERROR_LABELS[field], count }))
                .sort((first, second) => second.count - first.count || first.label.localeCompare(second.label, 'es'));
            return {
                ...entry,
                types,
                topTypes: types.slice(0, 3),
                avg: entry.audits > 0 ? entry.errors / entry.audits : 0
            };
        }).sort((first, second) =>
            second.errors - first.errors ||
            second.audits - first.audits ||
            first.name.localeCompare(second.name, 'es', { sensitivity: 'base' })
        );

        const attributedErrors = rows.reduce((sum, row) => sum + row.errors, 0);
        rows.forEach(row => {
            row.share = attributedErrors > 0 ? (row.errors / attributedErrors) * 100 : 0;
        });

        const operatorsWithoutErrors = [...operatorsSeen.entries()]
            .filter(([key]) => !operators.has(key))
            .map(([, name]) => name)
            .sort((first, second) => first.localeCompare(second, 'es', { sensitivity: 'base' }));

        return {
            cell: cellValue,
            audits: audits.length,
            auditsWithErrors,
            totalErrors,
            gcErrors,
            auditsWithoutOperator,
            rows,
            attributedErrors,
            operatorsWithoutErrors
        };
    }

    toggleCellDetail(cell) {
        this.cellDetail = this.isSelectedCell(cell) ? null : String(cell ?? '').trim();
        this.renderErrorFocusCards();
        this.renderCellDetailPanel();
        this.renderCellDetailTable();

        if (this.cellDetail) {
            const panel = document.getElementById('statsCellOperatorsPanel');
            if (panel) {
                const rect = panel.getBoundingClientRect();
                if (rect.top < 0 || rect.bottom > window.innerHeight) {
                    panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            }
        }
    }

    closeCellDetail() {
        this.cellDetail = null;
        this.renderErrorFocusCards();
        this.renderCellDetailPanel();
        this.renderCellDetailTable();
    }

    shortenOperatorName(name, maxLength = 26) {
        const text = String(name ?? '');
        return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
    }

    renderCellDetailPanel() {
        const container = document.getElementById('statsCellOperatorsPanel');
        if (!container) return;

        if (this.charts.cellOperators) {
            this.charts.cellOperators.destroy();
            delete this.charts.cellOperators;
        }

        if (!this.cellDetail) {
            container.hidden = true;
            container.innerHTML = '';
            return;
        }

        const detail = this.buildCellOperatorBreakdown(this.cellDetail);
        const cellLabel = this.formatCellLabel(detail.cell);
        const pctAudits = detail.audits > 0 ? Math.round((detail.auditsWithErrors / detail.audits) * 100) : 0;
        const header = `
            <div class="cell-operators-head">
                <div>
                    <span class="cell-operators-kicker">Detalle por operador</span>
                    <h3 class="cell-operators-title"><i class="fas fa-th" aria-hidden="true"></i> ${this.escapeHtml(cellLabel)}</h3>
                </div>
                <button type="button" class="cell-operators-close" data-cell-detail-close="1">
                    <i class="fas fa-times" aria-hidden="true"></i> Cerrar
                </button>
            </div>
        `;

        if (detail.rows.length === 0) {
            container.innerHTML = `
                ${header}
                <p class="cell-operators-empty">
                    <i class="fas fa-check-circle" aria-hidden="true"></i>
                    ${detail.audits === 0
                        ? 'No hay registros de esta celda con los filtros actuales.'
                        : 'Esta celda no tiene errores registrados con los filtros actuales.'}
                </p>
            `;
            container.hidden = false;
            return;
        }

        const topOperator = detail.rows[0];
        const chips = [
            { label: 'Errores acumulados', value: detail.totalErrors, danger: true },
            { label: 'Auditorías con error', value: detail.auditsWithErrors },
            { label: 'Operadores con error', value: detail.rows.length, danger: true },
            { label: '% auditorías con error', value: `${pctAudits}%` },
            { label: 'GC con errores', value: detail.gcErrors }
        ];

        const rowsHtml = detail.rows.map((row, index) => `
            <tr>
                <td class="text-center"><span class="cell-operator-rank${index === 0 ? ' is-top' : ''}">${index + 1}</span></td>
                <td>
                    <div class="cell-operator-name">
                        <strong>${this.escapeHtml(row.name)}</strong>
                        ${index === 0 ? '<span class="cell-operator-top-badge"><i class="fas fa-exclamation-triangle" aria-hidden="true"></i> Mayor error de la celda</span>' : ''}
                    </div>
                </td>
                <td class="text-center"><strong class="cell-operator-errors">${row.errors}</strong></td>
                <td>
                    <div class="cell-operator-share">
                        <span>${row.share.toFixed(1)}%</span>
                        <span class="cell-operator-share-bar"><span class="cell-operator-share-fill" style="width:${Math.max(4, Math.round(row.share))}%"></span></span>
                    </div>
                </td>
                <td class="text-center">${row.audits}</td>
                <td class="text-center">${row.avg.toFixed(2)}</td>
                <td>
                    <div class="cell-operator-types">
                        ${row.topTypes.length
                            ? row.topTypes.map(type => `<span class="cell-operator-type">${this.escapeHtml(type.label)} <strong>${type.count}</strong></span>`).join('')
                            : '<span class="cell-operator-type is-muted">Sin tipos registrados</span>'}
                    </div>
                </td>
            </tr>
        `).join('');

        const notes = [];
        if (detail.attributedErrors !== detail.totalErrors) {
            notes.push(`Los errores de una orden con varios operadores se atribuyen completos a cada operador, por eso el total atribuido (${detail.attributedErrors}) puede superar el total de la celda (${detail.totalErrors}).`);
        }
        if (detail.auditsWithoutOperator > 0) {
            notes.push(`${detail.auditsWithoutOperator} ${detail.auditsWithoutOperator === 1 ? 'auditoría con errores no tiene operador registrado' : 'auditorías con errores no tienen operador registrado'}.`);
        }
        if (detail.operatorsWithoutErrors.length > 0) {
            notes.push(`También trabajaron en esta celda sin errores: ${detail.operatorsWithoutErrors.map(name => this.escapeHtml(name)).join(', ')}.`);
        }

        container.innerHTML = `
            ${header}
            <div class="cell-operators-chips">
                ${chips.map(chip => `
                    <span class="cell-operator-chip">
                        <span class="cell-operator-chip-label">${chip.label}</span>
                        <span class="cell-operator-chip-value${chip.danger ? ' is-danger' : ''}">${chip.value}</span>
                    </span>
                `).join('')}
            </div>
            <div class="cell-operators-layout">
                <div class="cell-operators-chart-card">
                    <h4 class="cell-operators-chart-title"><i class="fas fa-chart-bar" aria-hidden="true"></i> Errores acumulados por operador</h4>
                    <div class="cell-operators-chart-box" style="height:${Math.max(220, detail.rows.length * 38 + 50)}px;">
                        <canvas id="chartCellOperators"></canvas>
                    </div>
                </div>
                <div class="cell-operators-table-wrap">
                    <table class="stats-table cell-operator-table">
                        <thead>
                            <tr>
                                <th class="text-center">#</th>
                                <th>Operador</th>
                                <th class="text-center">Errores</th>
                                <th>% del total</th>
                                <th class="text-center">Auditorías</th>
                                <th class="text-center">Prom.</th>
                                <th>Tipos de error</th>
                            </tr>
                        </thead>
                        <tbody>${rowsHtml}</tbody>
                    </table>
                </div>
            </div>
            ${notes.length ? `<p class="cell-operators-note"><i class="fas fa-circle-info" aria-hidden="true"></i> ${notes.join(' ')}</p>` : ''}
        `;
        container.hidden = false;
        container.dataset.topOperator = topOperator.name;
        this.renderCellOperatorsChart(detail);
    }

    renderCellOperatorsChart(detail) {
        const canvas = document.getElementById('chartCellOperators');
        if (!canvas) return;

        if (this.charts.cellOperators) {
            this.charts.cellOperators.destroy();
            delete this.charts.cellOperators;
        }

        this.charts.cellOperators = new Chart(canvas, {
            type: 'bar',
            data: {
                labels: detail.rows.map(row => this.shortenOperatorName(row.name)),
                datasets: [{
                    label: 'Errores acumulados',
                    data: detail.rows.map(row => row.errors),
                    backgroundColor: detail.rows.map((_, index) => `rgba(220, 53, 69, ${Math.max(0.35, 0.92 - index * 0.06)})`),
                    borderColor: '#c82333',
                    borderWidth: 1,
                    borderRadius: 6,
                    maxBarThickness: 26
                }]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: {
                        beginAtZero: true,
                        ticks: { stepSize: 1, precision: 0 },
                        grid: { color: 'rgba(108, 117, 125, 0.12)' }
                    },
                    y: {
                        grid: { display: false },
                        ticks: { font: { size: 11 }, autoSkip: false }
                    }
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            title: context => {
                                const row = detail.rows[context[0].dataIndex];
                                return row ? row.name : '';
                            },
                            label: context => {
                                const row = detail.rows[context.dataIndex];
                                if (!row) return '';
                                return [
                                    ` ${row.errors} ${row.errors === 1 ? 'error acumulado' : 'errores acumulados'}`,
                                    ` ${row.audits} ${row.audits === 1 ? 'auditoría con error' : 'auditorías con error'}`,
                                    ` ${row.share.toFixed(1)}% del total de operadores`
                                ];
                            }
                        }
                    }
                }
            }
        });
    }

    // ── 2. Tabla de registro diario ──────────────────────────
    renderDailyTable() {
        const container = document.getElementById('statsDailyTable');
        if (!container) return;

        const byDate = {};
        this.data.forEach(a => {
            const d = a.audit_date || 'Sin fecha';
            if (!byDate[d]) byDate[d] = { total: 0, withErrors: 0, noErrors: 0, gcErrors: 0, golfTown: 0, pga: 0, amazon: 0, allowance: 0, allowanceLoftLie: 0, allowanceSwingWeight: 0, orders: new Set() };
            byDate[d].total++;
            if (a.golftow === true) byDate[d].golfTown++;
            if (a.pga === true) byDate[d].pga++;
            if (a.amazon === true) byDate[d].amazon++;
            if (a.errors_found) byDate[d].withErrors++;
            else byDate[d].noErrors++;
            byDate[d].gcErrors += parseInt(a.gc_with_errors) || 0;
            if (a.allowance_found === true) {
                byDate[d].allowance++;
                if (a.allowance_loft_lie === true) byDate[d].allowanceLoftLie++;
                if (a.allowance_swing_weight === true) byDate[d].allowanceSwingWeight++;
            }
            if (a.order_number) byDate[d].orders.add(a.order_number);
        });

        const sortedDates = Object.keys(byDate).sort();
        if (sortedDates.length === 0) {
            container.innerHTML = '<p class="no-data-inline">Sin datos para el período seleccionado.</p>';
            return;
        }

        let html = `
            <table class="stats-table">
                <thead>
                    <tr>
                        <th>Fecha</th>
                        <th>Total Registros</th>
                        <th>GOLF TOWN</th>
                        <th>PGA</th>
                        <th>Amazon</th>
                        <th>Allowance</th>
                        <th>Loft &amp; Lie</th>
                        <th>Swing Weight</th>
                        <th>Sin Errores</th>
                        <th>Con Errores</th>
                        <th>GC con Errores</th>
                        <th>Órdenes Únicas</th>
                        <th>% Error</th>
                    </tr>
                </thead>
                <tbody>
        `;

        sortedDates.forEach(date => {
            const row = byDate[date];
            const pct = row.total > 0 ? Math.round((row.withErrors / row.total) * 100) : 0;
            const pctClass = pct === 0 ? 'pct-ok' : pct <= 30 ? 'pct-warn' : 'pct-bad';
            html += `
                <tr>
                    <td><strong>${this.formatDateDisplay(date)}</strong></td>
                    <td class="text-center">${row.total}</td>
                    <td class="text-center"><span class="golf-town-count ${row.golfTown > 0 ? 'is-active' : ''}">${row.golfTown}</span></td>
                    <td class="text-center"><span class="pga-count ${row.pga > 0 ? 'is-active' : ''}">${row.pga}</span></td>
                    <td class="text-center"><span class="amazon-count ${row.amazon > 0 ? 'is-active' : ''}">${row.amazon}</span></td>
                    <td class="text-center">${row.allowance}</td>
                    <td class="text-center">${row.allowanceLoftLie}</td>
                    <td class="text-center">${row.allowanceSwingWeight}</td>
                    <td class="text-center text-green">${row.noErrors}</td>
                    <td class="text-center text-red">${row.withErrors}</td>
                    <td class="text-center">${row.gcErrors}</td>
                    <td class="text-center">${row.orders.size}</td>
                    <td class="text-center"><span class="pct-badge ${pctClass}">${pct}%</span></td>
                </tr>
            `;
        });

        html += '</tbody></table>';
        container.innerHTML = html;
    }

    // ── 3. Auditorías GOLF TOWN ───────────────────────────────
    renderGolfTownTable() {
        const container = document.getElementById('statsGolfTownTable');
        if (!container) return;

        const golfTownAudits = this.data
            .filter(a => a.golftow === true)
            .sort((a, b) => (b.audit_date || '').localeCompare(a.audit_date || ''));

        if (golfTownAudits.length === 0) {
            container.innerHTML = `
                <div class="no-repeated">
                    <i class="fas fa-golf-ball" style="color:#b7791f;font-size:1.5rem;"></i>
                    <span>No hay auditorías GOLF TOWN en el período seleccionado.</span>
                </div>`;
            return;
        }

        let html = `
            <div class="golf-town-summary">
                <span class="golf-town-badge">${golfTownAudits.length} registro(s) GOLF TOWN</span>
            </div>
            <table class="stats-table">
                <thead>
                    <tr>
                        <th>Fecha</th>
                        <th>Orden</th>
                        <th>SH</th>
                        <th>Auditor</th>
                        <th>Celda</th>
                        <th>QTY GC</th>
                        <th>Errores</th>
                    </tr>
                </thead>
                <tbody>
        `;

        golfTownAudits.forEach(audit => {
            html += `
                <tr>
                    <td>${this.formatDateDisplay(audit.audit_date)}</td>
                    <td><strong>${audit.order_number || '-'}</strong></td>
                    <td>${audit.sh || '-'}</td>
                    <td>${audit.checked_by || '-'}</td>
                    <td>${audit.build_cell || '-'}</td>
                    <td class="text-center">${audit.qty_of_gc_in_order ?? '-'}</td>
                    <td class="text-center"><span class="badge ${audit.errors_found ? 'badge-danger' : 'badge-success'}">${audit.errors_found ? 'Sí' : 'No'}</span></td>
                </tr>
            `;
        });

        html += '</tbody></table>';
        container.innerHTML = html;
    }

    // ── 4. Auditorías PGA ─────────────────────────────────────
    renderPgaTable() {
        const container = document.getElementById('statsPgaTable');
        if (!container) return;

        const pgaAudits = this.data
            .filter(a => a.pga === true)
            .sort((a, b) => (b.audit_date || '').localeCompare(a.audit_date || ''));

        if (pgaAudits.length === 0) {
            container.innerHTML = `
                <div class="no-repeated">
                    <i class="fas fa-trophy" style="color:#2563eb;font-size:1.5rem;"></i>
                    <span>No hay auditorías PGA en el período seleccionado.</span>
                </div>`;
            return;
        }

        let html = `
            <div class="pga-summary">
                <span class="pga-badge">${pgaAudits.length} registro(s) PGA</span>
            </div>
            <table class="stats-table">
                <thead>
                    <tr>
                        <th>Fecha</th>
                        <th>Orden</th>
                        <th>SH</th>
                        <th>Auditor</th>
                        <th>Celda</th>
                        <th>QTY GC</th>
                        <th>Errores</th>
                    </tr>
                </thead>
                <tbody>
        `;

        pgaAudits.forEach(audit => {
            html += `
                <tr>
                    <td>${this.formatDateDisplay(audit.audit_date)}</td>
                    <td><strong>${audit.order_number || '-'}</strong></td>
                    <td>${audit.sh || '-'}</td>
                    <td>${audit.checked_by || '-'}</td>
                    <td>${audit.build_cell || '-'}</td>
                    <td class="text-center">${audit.qty_of_gc_in_order ?? '-'}</td>
                    <td class="text-center"><span class="badge ${audit.errors_found ? 'badge-danger' : 'badge-success'}">${audit.errors_found ? 'Sí' : 'No'}</span></td>
                </tr>
            `;
        });

        html += '</tbody></table>';
        container.innerHTML = html;
    }

    // ── 5. Auditorías Amazon ───────────────────────────────────
    renderAmazonTable() {
        const container = document.getElementById('statsAmazonTable');
        if (!container) return;

        const amazonAudits = this.data
            .filter(a => a.amazon === true)
            .sort((a, b) => (b.audit_date || '').localeCompare(a.audit_date || ''));

        if (amazonAudits.length === 0) {
            container.innerHTML = `
                <div class="no-repeated">
                    <i class="fab fa-amazon" style="color:#c2410c;font-size:1.5rem;"></i>
                    <span>No hay auditorías Amazon en el período seleccionado.</span>
                </div>`;
            return;
        }

        let html = `
            <div class="amazon-summary">
                <span class="amazon-badge">${amazonAudits.length} registro(s) Amazon</span>
            </div>
            <table class="stats-table">
                <thead>
                    <tr>
                        <th>Fecha</th>
                        <th>Orden</th>
                        <th>SH</th>
                        <th>Auditor</th>
                        <th>Celda</th>
                        <th>QTY GC</th>
                        <th>Errores</th>
                    </tr>
                </thead>
                <tbody>
        `;

        amazonAudits.forEach(audit => {
            html += `
                <tr>
                    <td>${this.formatDateDisplay(audit.audit_date)}</td>
                    <td><strong>${audit.order_number || '-'}</strong></td>
                    <td>${audit.sh || '-'}</td>
                    <td>${audit.checked_by || '-'}</td>
                    <td>${audit.build_cell || '-'}</td>
                    <td class="text-center">${audit.qty_of_gc_in_order ?? '-'}</td>
                    <td class="text-center"><span class="badge ${audit.errors_found ? 'badge-danger' : 'badge-success'}">${audit.errors_found ? 'Sí' : 'No'}</span></td>
                </tr>
            `;
        });

        html += '</tbody></table>';
        container.innerHTML = html;
    }

    // ── 6. Órdenes repetidas ─────────────────────────────────
    renderRepeatedOrders() {
        const container = document.getElementById('statsRepeatedOrders');
        if (!container) return;

        const orderMap = {};
        this.data.forEach(a => {
            if (!a.order_number) return;
            if (!orderMap[a.order_number]) orderMap[a.order_number] = [];
            orderMap[a.order_number].push(a);
        });

        const repeated = Object.entries(orderMap).filter(([, records]) => records.length > 1);

        if (repeated.length === 0) {
            container.innerHTML = `
                <div class="no-repeated">
                    <i class="fas fa-check-circle text-green"></i>
                    <span>No se encontraron órdenes repetidas en el período seleccionado.</span>
                </div>`;
            return;
        }

        repeated.sort((a, b) => b[1].length - a[1].length);

        let html = `
            <div class="repeated-summary">
                <span class="badge-repeated">${repeated.length} orden(es) repetida(s)</span>
            </div>
            <table class="stats-table">
                <thead>
                    <tr>
                        <th>Número de Orden</th>
                        <th>Veces Registrada</th>
                        <th>Fechas</th>
                        <th>Auditores</th>
                        <th>Celdas</th>
                    </tr>
                </thead>
                <tbody>
        `;

        repeated.forEach(([order, records]) => {
            const dates    = [...new Set(records.map(r => this.formatDateDisplay(r.audit_date)))].join(', ');
            const auditors = [...new Set(records.map(r => r.checked_by).filter(Boolean))].join(', ');
            const cells    = [...new Set(records.map(r => r.build_cell).filter(Boolean))].join(', ');
            html += `
                <tr>
                    <td><strong>${order}</strong> ${records.some(r => r.golftow === true) ? '<span class="golf-town-badge">GOLF TOWN</span>' : ''} ${records.some(r => r.pga === true) ? '<span class="pga-badge">PGA</span>' : ''} ${records.some(r => r.amazon === true) ? '<span class="amazon-badge">Amazon</span>' : ''}</td>
                    <td class="text-center"><span class="badge-count">${records.length}x</span></td>
                    <td>${dates}</td>
                    <td>${auditors}</td>
                    <td>${cells}</td>
                </tr>
            `;
        });

        html += '</tbody></table>';
        container.innerHTML = html;
    }

    // ── 4. Clasificación de errores por orden ────────────────
    renderErrorClassification() {
        const withErrors = this.data.filter(a => a.errors_found);

        const classified = withErrors.map(a => ({
            order:    a.order_number || '(sin orden)',
            date:     this.formatDateDisplay(a.audit_date),
            auditor:  a.checked_by || '-',
            cell:     a.build_cell || '-',
            gcErrors: parseInt(a.gc_with_errors) || 0,
            total:    this.getTotalErrors(a),
            isGolfTown: a.golftow === true,
            isPga:      a.pga === true,
            isAmazon:   a.amazon === true
        }));

        const low    = classified.filter(r => r.total >= 1 && r.total <= 2);
        const medium = classified.filter(r => r.total > 2 && r.total <= 5);
        const high   = classified.filter(r => r.total > 5);

        this.renderErrorList('count-low',    'list-low',    low);
        this.renderErrorList('count-medium', 'list-medium', medium);
        this.renderErrorList('count-high',   'list-high',   high);
    }

    renderErrorList(countId, listId, items) {
        const countEl = document.getElementById(countId);
        const listEl  = document.getElementById(listId);
        if (!countEl || !listEl) return;

        countEl.textContent = items.length;

        if (items.length === 0) {
            listEl.innerHTML = '<p class="no-data-inline">Sin registros en esta categoría.</p>';
            return;
        }

        let html = `
            <table class="stats-table stats-table-compact">
                <thead>
                    <tr>
                        <th>Orden</th>
                        <th>Fecha</th>
                        <th>Auditor</th>
                        <th>Celda</th>
                        <th>GC Err.</th>
                        <th>Total Err.</th>
                    </tr>
                </thead>
                <tbody>
        `;
        items.forEach(r => {
            html += `
                <tr>
                    <td><strong>${r.order}</strong> ${r.isGolfTown ? '<span class="golf-town-badge">GOLF TOWN</span>' : ''} ${r.isPga ? '<span class="pga-badge">PGA</span>' : ''} ${r.isAmazon ? '<span class="amazon-badge">Amazon</span>' : ''}</td>
                    <td>${r.date}</td>
                    <td>${r.auditor}</td>
                    <td>${r.cell}</td>
                    <td class="text-center">${r.gcErrors}</td>
                    <td class="text-center"><strong>${r.total}</strong></td>
                </tr>
            `;
        });
        html += '</tbody></table>';
        listEl.innerHTML = html;
    }

    // ── 5. Tipos de errores más frecuentes ───────────────────
    renderTopErrorTypes() {
        const tableContainer = document.getElementById('statsTopErrorTypesTable');
        const chartCanvas    = document.getElementById('chartTopErrors');
        if (!tableContainer || !chartCanvas) return;

        const withErrors = this.data.filter(a => a.errors_found);

        if (withErrors.length === 0) {
            tableContainer.innerHTML = '<p class="no-data-inline">No hay registros con errores en el período seleccionado.</p>';
            if (this.charts.topErrors) { this.charts.topErrors.destroy(); delete this.charts.topErrors; }
            return;
        }

        const totals = {};
        this.ERROR_FIELDS.forEach(field => {
            totals[field] = withErrors.reduce((sum, a) => sum + (parseInt(a[field]) || 0), 0);
        });

        const occurrences = {};
        this.ERROR_FIELDS.forEach(field => {
            occurrences[field] = withErrors.filter(a => (parseInt(a[field]) || 0) > 0).length;
        });

        const sorted = this.ERROR_FIELDS
            .map(field => ({
                field,
                label:  this.ERROR_LABELS[field],
                total:  totals[field],
                count:  occurrences[field],
                pct:    withErrors.length > 0 ? Math.round((occurrences[field] / withErrors.length) * 100) : 0
            }))
            .filter(e => e.total > 0)
            .sort((a, b) => b.total - a.total);

        if (sorted.length === 0) {
            tableContainer.innerHTML = '<p class="no-data-inline">No se registraron valores de error en los campos de tipo.</p>';
            if (this.charts.topErrors) { this.charts.topErrors.destroy(); delete this.charts.topErrors; }
            return;
        }

        const maxTotal = sorted[0].total;
        let html = `
            <table class="stats-table">
                <thead>
                    <tr>
                        <th>#</th>
                        <th>Tipo de Error</th>
                        <th>Valor Acumulado</th>
                        <th>Registros Afectados</th>
                        <th>% de Órdenes con Error</th>
                        <th>Frecuencia Visual</th>
                    </tr>
                </thead>
                <tbody>
        `;

        sorted.forEach((e, i) => {
            const barWidth  = maxTotal > 0 ? Math.round((e.total / maxTotal) * 100) : 0;
            const rankClass = i === 0 ? 'rank-gold' : i === 1 ? 'rank-silver' : i === 2 ? 'rank-bronze' : '';
            const pctClass  = e.pct === 0 ? 'pct-ok' : e.pct <= 30 ? 'pct-warn' : 'pct-bad';
            html += `
                <tr>
                    <td class="text-center">
                        <span class="rank-badge ${rankClass}">${i + 1}</span>
                    </td>
                    <td><strong>${e.label}</strong></td>
                    <td class="text-center"><strong>${e.total}</strong></td>
                    <td class="text-center">${e.count}</td>
                    <td class="text-center"><span class="pct-badge ${pctClass}">${e.pct}%</span></td>
                    <td>
                        <div class="freq-bar-track">
                            <div class="freq-bar-fill" style="width:${barWidth}%"></div>
                        </div>
                    </td>
                </tr>
            `;
        });

        html += '</tbody></table>';
        tableContainer.innerHTML = html;

        if (this.charts.topErrors) { this.charts.topErrors.destroy(); delete this.charts.topErrors; }

        const top10 = sorted.slice(0, 10);
        const palette = [
            '#dc3545','#fd7e14','#ffc107','#28a745','#17a2b8',
            '#667eea','#6f42c1','#e83e8c','#20c997','#6c757d'
        ];
        const colors = top10.map((_, i) => palette[i] || '#667eea');

        this.charts.topErrors = new Chart(chartCanvas, {
            type: 'bar',
            data: {
                labels: top10.map(e => e.label),
                datasets: [{
                    label: 'Valor Acumulado de Errores',
                    data: top10.map(e => e.total),
                    backgroundColor: colors.map(c => c + 'CC'),
                    borderColor: colors,
                    borderWidth: 2,
                    borderRadius: 6
                }]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: ctx => {
                                const e = top10[ctx.dataIndex];
                                return [
                                    ` Valor acumulado: ${e.total}`,
                                    ` Registros afectados: ${e.count}`,
                                    ` % de órdenes con error: ${e.pct}%`
                                ];
                            }
                        }
                    }
                },
                scales: {
                    x: { beginAtZero: true, ticks: { stepSize: 1 } },
                    y: { ticks: { font: { size: 12 } } }
                }
            }
        });
    }

    // ── 6. Gráfica de pastel ─────────────────────────────────
    renderPieChart() {
        const canvas = document.getElementById('chartPie');
        if (!canvas) return;

        if (this.charts.pie) { this.charts.pie.destroy(); delete this.charts.pie; }

        const withErrors = this.data.filter(a => a.errors_found).length;
        const noErrors   = this.data.length - withErrors;

        this.charts.pie = new Chart(canvas, {
            type: 'pie',
            data: {
                labels: ['Sin Errores', 'Con Errores'],
                datasets: [{
                    data: [noErrors, withErrors],
                    backgroundColor: ['#28a745', '#dc3545'],
                    borderColor: ['#fff', '#fff'],
                    borderWidth: 3
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { font: { size: 13 }, padding: 16 }
                    },
                    tooltip: {
                        callbacks: {
                            label: ctx => {
                                const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                                const pct = total > 0 ? Math.round((ctx.parsed / total) * 100) : 0;
                                return ` ${ctx.label}: ${ctx.parsed} (${pct}%)`;
                            }
                        }
                    }
                }
            }
        });
    }

    // ── 7. Gráfica de barras (registros por día) ─────────────
    renderBarChart() {
        const canvas = document.getElementById('chartBar');
        if (!canvas) return;

        if (this.charts.bar) { this.charts.bar.destroy(); delete this.charts.bar; }

        const byDate = {};
        this.data.forEach(a => {
            const d = a.audit_date || 'Sin fecha';
            if (!byDate[d]) byDate[d] = { ok: 0, err: 0 };
            if (a.errors_found) byDate[d].err++;
            else byDate[d].ok++;
        });

        const sortedDates = Object.keys(byDate).sort();
        const labels  = sortedDates.map(d => this.formatDateDisplay(d));
        const okData  = sortedDates.map(d => byDate[d].ok);
        const errData = sortedDates.map(d => byDate[d].err);

        this.charts.bar = new Chart(canvas, {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Sin Errores',
                        data: okData,
                        backgroundColor: 'rgba(40,167,69,0.8)',
                        borderColor: '#28a745',
                        borderWidth: 1,
                        borderRadius: 4
                    },
                    {
                        label: 'Con Errores',
                        data: errData,
                        backgroundColor: 'rgba(220,53,69,0.8)',
                        borderColor: '#dc3545',
                        borderWidth: 1,
                        borderRadius: 4
                    }
                ]
            },
            options: {
                responsive: true,
                scales: {
                    x: { stacked: true, ticks: { maxRotation: 45, font: { size: 11 } } },
                    y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } }
                },
                plugins: {
                    legend: { position: 'bottom' },
                    tooltip: { mode: 'index', intersect: false }
                }
            }
        });
    }

    // ── 8. Gráfica por celda ─────────────────────────────────
    renderCellChart() {
        const canvas = document.getElementById('chartCell');
        if (!canvas) return;

        if (this.charts.cell) { this.charts.cell.destroy(); delete this.charts.cell; }

        const byCell = {};
        this.getBaseCells().forEach(c => {
            byCell[c] = { ok: 0, err: 0, errorTypes: {} };
            this.ERROR_FIELDS.forEach(f => byCell[c].errorTypes[f] = 0);
        });

        this.data.forEach(a => {
            const c = this.getCellValue(a);
            if (!byCell[c]) {
                byCell[c] = { ok: 0, err: 0, errorTypes: {} };
                this.ERROR_FIELDS.forEach(f => byCell[c].errorTypes[f] = 0);
            }
            if (a.errors_found) {
                byCell[c].err++;
                this.ERROR_FIELDS.forEach(f => {
                    const val = parseInt(a[f]) || 0;
                    if (val > 0) byCell[c].errorTypes[f] += val;
                });
            } else {
                byCell[c].ok++;
            }
        });

        const activeCells = this.getActiveCellList(byCell, stats => stats.ok + stats.err > 0);
        const labels  = activeCells.map(c => this.formatCellLabel(c));
        const okData  = activeCells.map(c => byCell[c].ok);
        const errData = activeCells.map(c => byCell[c].err);

        this.charts.cell = new Chart(canvas, {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Sin Errores',
                        data: okData,
                        backgroundColor: 'rgba(102,126,234,0.8)',
                        borderColor: '#667eea',
                        borderWidth: 1,
                        borderRadius: 6
                    },
                    {
                        label: 'Con Errores',
                        data: errData,
                        backgroundColor: 'rgba(255,107,107,0.8)',
                        borderColor: '#ff6b6b',
                        borderWidth: 1,
                        borderRadius: 6
                    }
                ]
            },
            options: {
                responsive: true,
                scales: {
                    x: { stacked: false },
                    y: { beginAtZero: true, ticks: { stepSize: 1 } }
                },
                onClick: event => {
                    const chart = this.charts.cell;
                    if (!chart) return;
                    const points = chart.getElementsAtEventForMode(event, 'index', { intersect: false }, true);
                    if (!points.length) return;
                    const cell = activeCells[points[0].index];
                    if (cell) this.toggleCellDetail(cell);
                },
                onHover: (event, elements) => {
                    if (!event.native?.target) return;
                    const chart = this.charts.cell;
                    const points = chart
                        ? chart.getElementsAtEventForMode(event, 'index', { intersect: false }, true)
                        : [];
                    event.native.target.style.cursor = points.length || elements.length ? 'pointer' : 'default';
                },
                plugins: {
                    legend: { position: 'bottom' },
                    tooltip: {
                        callbacks: {
                            afterBody: ctx => {
                                const cell = activeCells[ctx[0].dataIndex];
                                const total = byCell[cell].ok + byCell[cell].err;
                                const pct = total > 0 ? Math.round((byCell[cell].err / total) * 100) : 0;
                                const errors = Object.entries(byCell[cell].errorTypes)
                                    .filter(([_, v]) => v > 0)
                                    .sort((a, b) => b[1] - a[1])
                                    .slice(0, 3)
                                    .map(([f, v]) => this.ERROR_LABELS[f] + ': ' + v)
                                    .join(', ');
                                const res = ['Total: ' + total, '% Error: ' + pct + '%', 'Clic para ver operadores'];
                                if (errors) res.push('Top Errores: ' + errors);
                                return res;
                            }
                        }
                    }
                }
            }
        });
    }

    // ── 9. Tabla de estadísticas detalladas por celda ────────
    renderCellDetailTable() {
        const container = document.getElementById('statsCellDetailTable');
        if (!container || !this.data || this.data.length === 0) {
            if (container) container.innerHTML = '<p class="no-data-inline">Sin datos para procesar.</p>';
            return;
        }

        const cellStats = {};

        this.getBaseCells().forEach(c => {
            cellStats[c] = { totalIngresos: 0, ingresosConError: 0, ingresosSinError: 0, totalErrores: 0, errorTypes: {} };
            this.ERROR_FIELDS.forEach(f => cellStats[c].errorTypes[f] = 0);
        });

        this.data.forEach(audit => {
            const cell = this.getCellValue(audit);
            if (!cellStats[cell]) {
                cellStats[cell] = { totalIngresos: 0, ingresosConError: 0, ingresosSinError: 0, totalErrores: 0, errorTypes: {} };
                this.ERROR_FIELDS.forEach(f => cellStats[cell].errorTypes[f] = 0);
            }
            cellStats[cell].totalIngresos++;
            if (audit.errors_found) {
                cellStats[cell].ingresosConError++;
            } else {
                cellStats[cell].ingresosSinError++;
            }
            this.ERROR_FIELDS.forEach(f => {
                const val = parseInt(audit[f]) || 0;
                cellStats[cell].errorTypes[f] += val;
                cellStats[cell].totalErrores  += val;
            });
        });

        const activeCells = this.getActiveCellList(cellStats, stats => stats.totalIngresos > 0);
        if (activeCells.length === 0) {
            container.innerHTML = '<p class="no-data-inline">Sin datos para el período seleccionado.</p>';
            return;
        }

        let totalAll = 0, totalErrorsAll = 0, totalWithErrorsAll = 0;

        let html = `
            <table class="stats-table">
                <thead>
                    <tr>
                        <th>Celda</th>
                        <th>Total Ingresos</th>
                        <th>Ingresos Sin Error</th>
                        <th>Ingresos Con Error</th>
                        <th>% Con Error</th>
                        <th>Total Errores</th>
                        <th>Errores Promedio</th>
                    </tr>
                </thead>
                <tbody>
        `;

        activeCells.forEach(cell => {
            const s   = cellStats[cell];
            const pct = s.totalIngresos > 0 ? Math.round((s.ingresosConError / s.totalIngresos) * 100) : 0;
            const avg = s.ingresosConError > 0 ? (s.totalErrores / s.ingresosConError).toFixed(2) : '0.00';
            const pctClass = pct === 0 ? 'pct-ok' : pct <= 30 ? 'pct-warn' : 'pct-bad';

            totalAll           += s.totalIngresos;
            totalErrorsAll     += s.totalErrores;
            totalWithErrorsAll += s.ingresosConError;

            html += `
                <tr class="cell-detail-row${this.isSelectedCell(cell) ? ' is-active' : ''}" data-cell-detail="${this.escapeHtml(cell)}" tabindex="0" role="button" aria-label="Ver operadores con errores de ${this.escapeHtml(this.formatCellLabel(cell))}">
                    <td><strong>${this.escapeHtml(this.formatCellLabel(cell))}</strong> <i class="fas fa-users cell-detail-row-icon" aria-hidden="true"></i></td>
                    <td class="text-center"><strong>${s.totalIngresos}</strong></td>
                    <td class="text-center text-green">${s.ingresosSinError}</td>
                    <td class="text-center text-red">${s.ingresosConError}</td>
                    <td class="text-center"><span class="pct-badge ${pctClass}">${pct}%</span></td>
                    <td class="text-center"><strong>${s.totalErrores}</strong></td>
                    <td class="text-center">${avg}</td>
                </tr>
            `;
        });

        const totalPct      = totalAll > 0 ? Math.round((totalWithErrorsAll / totalAll) * 100) : 0;
        const totalAvg      = totalWithErrorsAll > 0 ? (totalErrorsAll / totalWithErrorsAll).toFixed(2) : '0.00';
        const totalPctClass = totalPct === 0 ? 'pct-ok' : totalPct <= 30 ? 'pct-warn' : 'pct-bad';

        html += `
            <tr class="totals-row">
                <td><strong>TOTAL</strong></td>
                <td class="text-center"><strong>${totalAll}</strong></td>
                <td class="text-center text-green"><strong>${totalAll - totalWithErrorsAll}</strong></td>
                <td class="text-center text-red"><strong>${totalWithErrorsAll}</strong></td>
                <td class="text-center"><span class="pct-badge ${totalPctClass}">${totalPct}%</span></td>
                <td class="text-center"><strong>${totalErrorsAll}</strong></td>
                <td class="text-center"><strong>${totalAvg}</strong></td>
            </tr>
        </tbody></table>

        <div style="margin-top:30px;">
            <h3 style="margin-bottom:15px; color:#333;">
                <i class="fas fa-bug"></i> Desglose de Tipos de Errores por Celda
            </h3>
            <table class="stats-table">
                <thead>
                    <tr>
                        <th>Tipo de Error</th>
                        ${activeCells.map(c => `<th class="text-center">${this.escapeHtml(this.formatCellLabel(c))}</th>`).join('')}
                        <th class="text-center">Total</th>
                    </tr>
                </thead>
                <tbody>
        `;

        this.ERROR_FIELDS.forEach(field => {
            let rowTotal = 0;
            const cells = activeCells.map(cell => {
                const val = cellStats[cell].errorTypes[field];
                rowTotal += val;
                return `<td class="text-center">${val > 0 ? val : '-'}</td>`;
            }).join('');

            html += `
                <tr>
                    <td><strong>${this.ERROR_LABELS[field]}</strong></td>
                    ${cells}
                    <td class="text-center"><strong>${rowTotal > 0 ? rowTotal : '-'}</strong></td>
                </tr>
            `;
        });

        html += '</tbody></table></div>';
        container.innerHTML = html;
    }

    // ── 10. Tabla por usuario ─────────────────────────────────
    renderUserTable() {
        const container = document.getElementById('statsUserTable');
        if (!container) return;

        const byUserDate = {};
        this.data.forEach(a => {
            const user = a.checked_by || 'Sin asignar';
            const date = a.audit_date || 'Sin fecha';
            const key  = `${user}||${date}`;
            if (!byUserDate[key]) byUserDate[key] = { user, date, ok: 0, err: 0, gcErrors: 0, golfTown: 0, pga: 0, amazon: 0 };
            if (a.golftow === true) byUserDate[key].golfTown++;
            if (a.pga === true) byUserDate[key].pga++;
            if (a.amazon === true) byUserDate[key].amazon++;
            if (a.errors_found) {
                byUserDate[key].err++;
                byUserDate[key].gcErrors += parseInt(a.gc_with_errors) || 0;
            } else {
                byUserDate[key].ok++;
            }
        });

        const rows = Object.values(byUserDate).sort((a, b) => {
            if (a.user < b.user) return -1;
            if (a.user > b.user) return 1;
            return a.date.localeCompare(b.date);
        });

        if (rows.length === 0) {
            container.innerHTML = '<p class="no-data-inline">Sin datos.</p>';
            return;
        }

        const userTotals = {};
        rows.forEach(r => {
            if (!userTotals[r.user]) userTotals[r.user] = { ok: 0, err: 0, gcErrors: 0, golfTown: 0, pga: 0, amazon: 0 };
            userTotals[r.user].ok       += r.ok;
            userTotals[r.user].err      += r.err;
            userTotals[r.user].gcErrors += r.gcErrors;
            userTotals[r.user].golfTown += r.golfTown;
            userTotals[r.user].pga       += r.pga;
            userTotals[r.user].amazon    += r.amazon;
        });

        let html = `
            <table class="stats-table">
                <thead>
                    <tr>
                        <th>Auditor</th>
                        <th>Fecha</th>
                        <th>Ingresos Sin Errores</th>
                        <th>Ingresos Con Errores</th>
                        <th>Total del Día</th>
                        <th>GOLF TOWN</th>
                        <th>PGA</th>
                        <th>Amazon</th>
                        <th>GC con Errores</th>
                        <th>% Error del Día</th>
                    </tr>
                </thead>
                <tbody>
        `;

        let lastUser = null;
        rows.forEach(r => {
            const total    = r.ok + r.err;
            const pct      = total > 0 ? Math.round((r.err / total) * 100) : 0;
            const pctClass = pct === 0 ? 'pct-ok' : pct <= 30 ? 'pct-warn' : 'pct-bad';
            const isNewUser = r.user !== lastUser;
            lastUser = r.user;

            html += `
                <tr class="${isNewUser ? 'user-row-start' : ''}">
                    <td>${isNewUser ? `<strong>${r.user}</strong>` : ''}</td>
                    <td>${this.formatDateDisplay(r.date)}</td>
                    <td class="text-center text-green">${r.ok}</td>
                    <td class="text-center text-red">${r.err}</td>
                    <td class="text-center"><strong>${total}</strong></td>
                    <td class="text-center"><span class="golf-town-count ${r.golfTown > 0 ? 'is-active' : ''}">${r.golfTown}</span></td>
                    <td class="text-center"><span class="pga-count ${r.pga > 0 ? 'is-active' : ''}">${r.pga}</span></td>
                    <td class="text-center"><span class="amazon-count ${r.amazon > 0 ? 'is-active' : ''}">${r.amazon}</span></td>
                    <td class="text-center">${r.gcErrors}</td>
                    <td class="text-center"><span class="pct-badge ${pctClass}">${pct}%</span></td>
                </tr>
            `;
        });

            html += '<tr class="totals-separator"><td colspan="10"></td></tr>';

        Object.entries(userTotals).forEach(([user, t]) => {
            const total    = t.ok + t.err;
            const pct      = total > 0 ? Math.round((t.err / total) * 100) : 0;
            const pctClass = pct === 0 ? 'pct-ok' : pct <= 30 ? 'pct-warn' : 'pct-bad';
            html += `
                <tr class="totals-row">
                    <td colspan="2"><strong>TOTAL – ${user}</strong></td>
                    <td class="text-center text-green"><strong>${t.ok}</strong></td>
                    <td class="text-center text-red"><strong>${t.err}</strong></td>
                    <td class="text-center"><strong>${total}</strong></td>
                    <td class="text-center"><strong>${t.golfTown}</strong></td>
                    <td class="text-center"><strong>${t.pga}</strong></td>
                    <td class="text-center"><strong>${t.amazon}</strong></td>
                    <td class="text-center"><strong>${t.gcErrors}</strong></td>
                    <td class="text-center"><span class="pct-badge ${pctClass}">${pct}%</span></td>
                </tr>
            `;
        });

        html += '</tbody></table>';
        container.innerHTML = html;
    }

    // ── Helpers de visibilidad ───────────────────────────────
    // Galeria de imagenes de evidencia
    renderEvidenceGallery() {
        const container = document.getElementById('statsEvidenceGallery');
        if (!container) return;

        const images = this.imagesData || [];

        if (images.length === 0) {
            container.innerHTML = `
                <div class="no-repeated">
                    <i class="fas fa-camera-slash" style="color:#6c757d;font-size:1.5rem;"></i>
                    <span>No hay imágenes de evidencia en el período seleccionado.</span>
                </div>`;
            return;
        }

        // Agrupar imagenes por dotaudit_id
        const byAudit = {};
        images.forEach(img => {
            if (!byAudit[img.dotaudit_id]) byAudit[img.dotaudit_id] = [];
            byAudit[img.dotaudit_id].push(img);
        });

        // Mapa de auditorias por ID
        const auditMap = {};
        this.data.forEach(a => { auditMap[a.id] = a; });

        let html = `<div class="evidence-gallery-wrapper">`;

        Object.keys(byAudit).forEach(auditId => {
            const audit   = auditMap[auditId];
            const imgs    = byAudit[auditId];
            const order   = audit?.order_number || '(sin orden)';
            const date    = audit ? this.formatDateDisplay(audit.audit_date) : '-';
            const auditor = audit?.checked_by || '-';
            const cell    = audit?.build_cell || '-';
            const gcErr   = audit?.gc_with_errors || 0;

            html += `
                <div class="evidence-audit-block">
                    <div class="evidence-audit-header">
                        <div class="evidence-audit-info">
                            <span class="evidence-order"><i class="fas fa-hashtag"></i> Orden: <strong>${order}</strong> ${audit?.golftow === true ? '<span class="golf-town-badge">GOLF TOWN</span>' : ''} ${audit?.pga === true ? '<span class="pga-badge">PGA</span>' : ''} ${audit?.amazon === true ? '<span class="amazon-badge">Amazon</span>' : ''}</span>
                            <span class="evidence-meta"><i class="fas fa-calendar-alt"></i> ${date}</span>
                            <span class="evidence-meta"><i class="fas fa-user"></i> ${auditor}</span>
                            <span class="evidence-meta"><i class="fas fa-th"></i> Celda ${cell}</span>
                            <span class="evidence-meta"><i class="fas fa-golf-ball"></i> ${gcErr} GC con errores</span>
                        </div>
                        <span class="evidence-img-count"><i class="fas fa-images"></i> ${imgs.length} imagen(es)</span>
                    </div>
                    <div class="evidence-img-grid">
                        ${imgs.map(img => `
                            <div class="evidence-img-thumb" onclick="auditApp.openLightbox('${img.image_url}')" title="Ver imagen">
                                <img src="${img.image_url}" alt="Evidencia" loading="lazy">
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
        });

        html += `</div>`;
        container.innerHTML = html;
    }

    showLoading(show) {
        const el = document.getElementById('statsLoadingSpinner');
        if (el) el.style.display = show ? 'block' : 'none';
    }

    showContent(show) {
        const el = document.getElementById('statsContent');
        if (el) el.style.display = show ? 'block' : 'none';
    }

    showNoData(show) {
        const el = document.getElementById('statsNoData');
        if (el) el.style.display = show ? 'flex' : 'none';
    }
}

// ── Inicialización de pestañas ───────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    const tabBtns     = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.dataset.tab;
            tabBtns.forEach(b => b.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));
            btn.classList.add('active');
            const targetEl = document.getElementById(`tab-${target}`);
            if (targetEl) targetEl.classList.add('active');
        });
    });

    const waitForAPI = setInterval(() => {
        if (window.auditAPI) {
            clearInterval(waitForAPI);
            window.statsModule = new StatsModule(window.auditAPI);
        }
    }, 100);
});
