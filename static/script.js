let currentUser = null;

// ================== Initialize ==================
document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    checkAuth().then(() => {
        loadData();
    });
});

async function checkAuth() {
    try {
        const res = await fetch('/api/auth/me');
        const user = await res.json();
        currentUser = user;

        // Show/Hide admin elements
        const adminElements = document.querySelectorAll('.admin-only');
        if (user.role === 'admin') {
            adminElements.forEach(el => el.style.display = '');
        } else {
            adminElements.forEach(el => el.style.display = 'none');
        }

        // Display user info
        const nameDisplay = document.getElementById('currentUserDisplay');
        const roleDisplay = document.getElementById('currentUserRole');
        if (nameDisplay) nameDisplay.textContent = user.full_name || user.username;
        if (roleDisplay) roleDisplay.textContent = user.role;

    } catch (e) {
        console.error('Auth error', e);
    }
}

// ================== Theme Operations ==================
function initTheme() {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme) {
        currentTheme = savedTheme;
    } else {
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        currentTheme = prefersDark ? 'dark' : 'light';
    }
    applyTheme(currentTheme);
}

function toggleTheme() {
    currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
    applyTheme(currentTheme);
    localStorage.setItem('theme', currentTheme);
    showToast(`Đã chuyển sang giao diện ${currentTheme === 'dark' ? 'tối' : 'sáng'}`, 'success');
}

function applyTheme(theme) {
    if (theme === 'light') {
        document.documentElement.setAttribute('data-theme', 'light');
        document.getElementById('themeSlider').textContent = '☀️';
    } else {
        document.documentElement.removeAttribute('data-theme');
        document.getElementById('themeSlider').textContent = '🌙';
    }
}

// ================== Data Operations ==================
async function loadData() {
    const loading = document.getElementById('loading');
    const spreadsheetWrapper = document.getElementById('spreadsheetWrapper');
    const emptyState = document.getElementById('emptyState');

    loading.style.display = 'flex';
    spreadsheetWrapper.style.display = 'none';
    emptyState.style.display = 'none';
    setStatus('Đang tải dữ liệu...');

    try {
        const response = await fetch('/api/data');
        const result = await response.json();

        if (result.success && Array.isArray(result.data) && result.data.length > 0) {
            tableData = result.data;

            // ALWAYS use DEFAULT_COLUMNS order to ensure consistency
            // Only include columns that exist in DEFAULT_COLUMNS
            tableColumns = [...DEFAULT_COLUMNS];

            renderSpreadsheet();
            updateRowCount();

            spreadsheetWrapper.style.display = 'block';
            setStatus('Sẵn sàng');
        } else {
            // No data - use default columns structure
            tableData = [];
            tableColumns = [...DEFAULT_COLUMNS]; // Use default columns

            // Show empty spreadsheet (not empty state) so user can add rows
            renderSpreadsheet();
            updateRowCount();
            spreadsheetWrapper.style.display = 'block';
            setStatus('Bảng trống - Bấm "Thêm dòng" để bắt đầu');
        }
    } catch (error) {
        console.error('Error loading data:', error);
        showToast('Lỗi khi tải dữ liệu', 'error');
        emptyState.style.display = 'block';
        setStatus('Lỗi tải dữ liệu');
    } finally {
        loading.style.display = 'none';
    }
}

// ================== Global Variables ==================
let tableData = [];
let tableColumns = [];
let originalColumnOrder = []; // Keep original order from API
let currentTheme = 'dark';
let selectedRows = new Set();
let pendingChanges = {};
let rowToDelete = null;
let isNewRow = false;

// Key field configuration - Mã DMS is the primary key
const KEY_FIELD = 'Mã DMS';

// Default columns when no data exists (matches GKHL table structure - 54 columns)
// Default columns when no data exists (matches GKHL table structure - 54 columns)
const DEFAULT_COLUMNS = [
    'Mã DMS', 'Tên cửa hàng', 'Người đại diện', 'Sinh nhật', 'STK', 'Ngân hàng',
    'Người thụ hưởng', 'Kênh', 'Loại hình cửa hàng', 'PHÂN LOẠI KHÁCH HÀNG',
    'Mã NV', 'Tên NV', 'Mã GSBH', 'Mã ASM', 'SĐT Zalo', 'SĐT Định danh', 'SĐT DMS',
    'Loai Hợp đồng', 'Đăng ký mức doanh số', 'Nhóm hàng', 'Đăng ký trưng bày/ Quảng cáo',
    'NX_TB1', 'NX_TB2', 'NX_TB3', 'NX_TB4', 'NX_Số lượng vật dụng',
    'NC_TB1', 'NC_TB2', 'NC_Số lượng vật dụng', 'DH_TB1', 'DH_TB2', 'DH_Số lượng vật dụng',
    'Tủ HL 4 tầng', 'TB đầu kệ', 'Kệ BC + KĐR', 'Tủ HL 3 tầng', 'Giá TB dầu dây', 'Kệ TB dầu dây',
    'Thi công (áp dụng chọn OTC và đăng ký thi công)',
    'Diện tích Quảng cáo(áp dụng chọn OTC và đăng ký thi công) lấy theo DS 4M',
    'Loại hình quảng cáo(áp dụng chọn OTC và đăng ký thi công)',
    'Hình ảnh cửa hàng', 'Trạng thái Duyệt HĐ', 'Người duyệt HĐ', 'Ngày duyệt HĐ',
    'Đã ký HĐ', 'Hình hợp đồng đã ký', '(1) TB Nguyên Xuân (NX)', '(2) TB Ngọc Châu (NC)',
    '(3) TB Dạ Hương (DH)', '(4) TB Hoa Linh', '(5) TB Gia Tăng 1', '(5) TB Gia Tăng 2', '(5) TB Gia Tăng 3'
];

function renderSpreadsheet() {
    const tableHeader = document.getElementById('tableHeader');
    const tableBody = document.getElementById('tableBody');
    if (!tableHeader || !tableBody) return;

    const isAdmin = currentUser && currentUser.role === 'admin';

    // Render header with checkbox
    let headerHtml = '<tr>';
    if (isAdmin) {
        headerHtml += '<th class="checkbox-col"><input type="checkbox" onchange="toggleSelectAll(this)" title="Chọn tất cả"></th>';
    }
    headerHtml += '<th class="row-num-col">#</th>';

    tableColumns.forEach((col, idx) => {
        headerHtml += `<th class="col-header" data-col="${idx}">${escapeHtml(col)}</th>`;
    });

    if (isAdmin) {
        headerHtml += '<th class="action-col">Xóa</th>';
    }
    headerHtml += '</tr>';
    tableHeader.innerHTML = headerHtml;

    // Render body
    let bodyHtml = '';
    tableData.forEach((row, rowIndex) => {
        bodyHtml += renderRow(row, rowIndex);
    });
    tableBody.innerHTML = bodyHtml;

    selectedRows.clear();
    updateDeleteButton();
}

function renderRow(row, rowIndex) {
    const isAdmin = currentUser && currentUser.role === 'admin';
    const rowId = row['Row ID'] || row['_RowNumber'] || rowIndex;

    let html = `<tr data-row-index="${rowIndex}" data-row-id="${rowId}">`;

    if (isAdmin) {
        html += `<td class="checkbox-col"><input type="checkbox" onchange="toggleRowSelect(${rowIndex}, this)" data-row="${rowIndex}"></td>`;
    }

    html += `<td class="row-num-col">${rowIndex + 1}</td>`;

    tableColumns.forEach((col, colIndex) => {
        const rawValue = row[col] ?? '';
        const displayValue = formatCellValue(rawValue);
        const editValue = getEditableValue(rawValue);

        html += `<td class="cell ${isAdmin ? 'editable' : ''}" 
                    data-row="${rowIndex}" 
                    data-col="${colIndex}" 
                    data-field="${escapeHtml(col)}"
                    onclick="selectCell(this)"
                    ${isAdmin ? 'ondblclick="startEdit(this)"' : ''}>
                    <div class="cell-content" title="${escapeHtml(editValue)}">${displayValue || '<span class="empty-cell">-</span>'}</div>`;

        if (isAdmin) {
            html += `<input type="text" class="cell-input" value="${escapeHtml(editValue)}" 
                           onblur="endEdit(this)" 
                           onkeydown="handleCellKeydown(event, this)">`;
        }

        html += `</td>`;
    });

    if (isAdmin) {
        html += `<td class="action-col"><button class="delete-row-btn" onclick="deleteRow(${rowIndex})" title="Xóa dòng">🗑️</button></td>`;
    }

    html += '</tr>';
    return html;
}

function startEdit(cell) {
    // Only admin can edit
    if (!currentUser || currentUser.role !== 'admin') {
        showToast('Bạn không có quyền chỉnh sửa', 'error');
        return;
    }

    // Remove editing from other cells
    document.querySelectorAll('.cell.editing').forEach(c => {
        c.classList.remove('editing');
    });

    cell.classList.add('editing');
    const input = cell.querySelector('.cell-input');
    input.focus();
    input.select();
}

function endEdit(input) {
    const cell = input.closest('.cell');
    const rowIndex = parseInt(cell.dataset.row);
    const field = cell.dataset.field;
    const newValue = input.value.trim(); // Trim whitespace
    const oldValue = getEditableValue(tableData[rowIndex][field] ?? '').trim();

    cell.classList.remove('editing');

    if (newValue !== oldValue) {
        console.log(`[EDIT] Row ${rowIndex}, Field: ${field}, Old: "${oldValue}", New: "${newValue}"`);

        // Update local data
        tableData[rowIndex][field] = newValue;

        // Update display
        const displayValue = formatCellValue(newValue);
        cell.querySelector('.cell-content').innerHTML = displayValue || '<span class="empty-cell">-</span>';
        cell.querySelector('.cell-content').title = newValue;

        // Mark as changed
        cell.classList.add('changed');

        // Save the change
        const isNewRow = tableData[rowIndex]._isNew === true;

        // If this is the key field being set for the first time on a new row
        if (field === KEY_FIELD && isNewRow && newValue) {
            showToast(`Đã nhập ${KEY_FIELD}. Tiếp tục nhập dữ liệu rồi bấm Ctrl+S để lưu.`, 'success');
            setStatus(`Đã nhập ${KEY_FIELD}`);
        } else if (newValue || !isNewRow) {
            // Auto-save for existing rows or if there's a value
            saveRow(rowIndex);
        } else {
            showToast(`Vui lòng nhập ${KEY_FIELD} trước`, 'error');
        }
    }
}

function handleCellKeydown(event, input) {
    const cell = input.closest('.cell');
    const rowIndex = parseInt(cell.dataset.row);
    const colIndex = parseInt(cell.dataset.col);

    if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
        // Move to next row
        const nextRow = document.querySelector(`td[data-row="${rowIndex + 1}"][data-col="${colIndex}"]`);
        if (nextRow) {
            selectCell(nextRow);
            startEdit(nextRow);
        }
    } else if (event.key === 'Escape') {
        event.preventDefault();
        // Restore original value
        const originalValue = getEditableValue(tableData[rowIndex][cell.dataset.field] ?? '');
        input.value = originalValue;
        cell.classList.remove('editing');
    } else if (event.key === 'Tab') {
        event.preventDefault();
        input.blur();
        // Move to next/previous column
        const nextCol = event.shiftKey ? colIndex - 1 : colIndex + 1;
        const nextCell = document.querySelector(`td[data-row="${rowIndex}"][data-col="${nextCol}"]`);
        if (nextCell) {
            selectCell(nextCell);
            startEdit(nextCell);
        }
    }
}

// ================== Row Operations ==================
function addNewRow() {
    // Create empty row with all columns (locally, not sent to server yet)
    const newRow = { _isNew: true }; // Mark as new row
    tableColumns.forEach(col => {
        newRow[col] = '';
    });

    // Add to local data
    tableData.push(newRow);

    // Re-render the table
    renderSpreadsheet();
    updateRowCount();

    // Scroll to new row and focus on key field
    const tableBody = document.getElementById('tableBody');
    const lastRow = tableBody.lastElementChild;
    if (lastRow) {
        lastRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        lastRow.classList.add('new-row'); // Visual indicator

        // Find and focus the key field cell
        const keyFieldIndex = tableColumns.indexOf(KEY_FIELD);
        const keyCell = lastRow.querySelector(`.cell[data-col="${keyFieldIndex}"]`);
        if (keyCell) {
            setTimeout(() => {
                selectCell(keyCell);
                startEdit(keyCell);
            }, 300);
        }
    }

    showToast(`Nhập ${KEY_FIELD} rồi tiếp tục điền dữ liệu`, 'success');
    setStatus(`Nhập ${KEY_FIELD} để tạo dòng mới`);
}

async function saveRow(rowIndex) {
    const row = tableData[rowIndex];
    const keyValue = row[KEY_FIELD];
    const isNewRow = row._isNew === true;

    console.log('[SAVE] Row index:', rowIndex);
    console.log('[SAVE] Is new row:', isNewRow);
    console.log('[SAVE] Key field value:', keyValue);
    console.log('[SAVE] Row ID:', row['Row ID']);
    console.log('[SAVE] Full row data:', row);

    // Validate key field
    if (!keyValue || !keyValue.trim()) {
        showToast(`Không thể lưu: Thiếu ${KEY_FIELD}`, 'error');
        setStatus(`Cần nhập ${KEY_FIELD}`);
        return;
    }

    // For existing rows, validate Row ID exists
    if (!isNewRow && !row['Row ID']) {
        showToast('Không thể cập nhật: Thiếu Row ID. Vui lòng tải lại trang.', 'error');
        setStatus('Lỗi: Thiếu Row ID');
        console.error('[SAVE] Missing Row ID for existing row. Full row:', row);
        return;
    }

    setStatus(isNewRow ? 'Đang thêm dòng mới...' : 'Đang cập nhật...');

    // Prepare data: remove internal fields starting with _ (like _isNew, _RowNumber)
    // But KEEP Row ID which is required for Edit operations
    const dataToSend = {};
    for (const [key, value] of Object.entries(row)) {
        // Skip internal fields starting with underscore
        if (key.startsWith('_')) {
            continue;
        }
        dataToSend[key] = value;
    }

    console.log('[SAVE] Data to send:', dataToSend);
    console.log('[SAVE] Row ID in data:', dataToSend['Row ID']);

    try {
        const response = await fetch('/api/data', {
            method: isNewRow ? 'POST' : 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(dataToSend)
        });

        const result = await response.json();
        console.log('[SAVE] Response:', result);

        if (result.success) {
            // Update local data with the result from server (contains Row ID, etc.)
            if (result.data) {
                // AppSheet Find returns a list, Add/Edit might return an object or list
                let returnedRow = null;
                if (Array.isArray(result.data)) {
                    returnedRow = result.data[0];
                } else if (result.data.Rows && Array.isArray(result.data.Rows)) {
                    returnedRow = result.data.Rows[0];
                } else if (typeof result.data === 'object' && result.data !== null) {
                    returnedRow = result.data;
                }

                if (returnedRow) {
                    console.log('[SAVE] Updating local row with server data:', returnedRow);
                    // Merge server data into local data (preserves Row ID for future edits)
                    tableData[rowIndex] = { ...tableData[rowIndex], ...returnedRow };

                    // Update the tr's data-row-id attribute too
                    const tr = document.querySelector(`tr[data-row-index="${rowIndex}"]`);
                    if (tr && returnedRow['Row ID']) {
                        tr.dataset.rowId = returnedRow['Row ID'];
                    }
                }
            }

            // Remove _isNew flag after successful save
            if (isNewRow) {
                delete tableData[rowIndex]._isNew;
                showToast('Đã thêm dòng mới thành công', 'success');
            } else {
                showToast('Đã cập nhật thành công', 'success');
            }

            setStatus('Đã lưu');
            document.getElementById('lastSaved').textContent = `Lưu lúc ${new Date().toLocaleTimeString('vi-VN')}`;

            // Remove changed indicator and new-row class after save
            setTimeout(() => {
                document.querySelectorAll(`td[data-row="${rowIndex}"].changed`).forEach(cell => {
                    cell.classList.remove('changed');
                });
                const tr = document.querySelector(`tr[data-row-index="${rowIndex}"]`);
                if (tr) tr.classList.remove('new-row');
            }, 1000);
        } else {
            console.error('[SAVE] Error:', result.error);
            showToast(result.error || 'Lỗi lưu dữ liệu', 'error');
            setStatus('Lỗi lưu');
        }
    } catch (error) {
        console.error('[SAVE] Exception:', error);
        showToast('Lỗi kết nối đến server', 'error');
        setStatus('Lỗi lưu');
    }
}

async function deleteRow(rowIndex) {
    const row = tableData[rowIndex];
    const keyValue = row[KEY_FIELD];

    if (!keyValue) {
        // Just remove from local data if no key
        tableData.splice(rowIndex, 1);
        renderSpreadsheet();
        updateRowCount();
        showToast('Đã xóa dòng', 'success');
        return;
    }

    if (!confirm(`Bạn có chắc muốn xóa dòng có ${KEY_FIELD} = "${keyValue}"?`)) {
        return;
    }

    setStatus('Đang xóa...');

    try {
        const response = await fetch('/api/data', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(row)
        });

        const result = await response.json();

        if (result.success) {
            // Remove from local data
            tableData.splice(rowIndex, 1);
            renderSpreadsheet();
            updateRowCount();
            showToast('Đã xóa dòng', 'success');
            setStatus('Sẵn sàng');
        } else {
            showToast(result.error || 'Lỗi xóa dữ liệu', 'error');
            setStatus('Lỗi xóa');
        }
    } catch (error) {
        console.error('Error deleting row:', error);
        showToast('Lỗi xóa dữ liệu', 'error');
        setStatus('Lỗi xóa');
    }
}

// ================== Selection Operations ==================
function toggleSelectAll(checkbox) {
    const rowCheckboxes = document.querySelectorAll('#tableBody input[type="checkbox"]');
    rowCheckboxes.forEach((cb, idx) => {
        cb.checked = checkbox.checked;
        if (checkbox.checked) {
            selectedRows.add(idx);
        } else {
            selectedRows.delete(idx);
        }
    });
    updateDeleteButton();
}

function toggleRowSelect(rowIndex, checkbox) {
    if (checkbox.checked) {
        selectedRows.add(rowIndex);
    } else {
        selectedRows.delete(rowIndex);
    }
    updateDeleteButton();
}

function updateDeleteButton() {
    const btn = document.getElementById('deleteSelectedBtn');
    const count = document.getElementById('selectedCount');

    if (selectedRows.size > 0) {
        btn.style.display = 'inline-flex';
        count.textContent = selectedRows.size;
    } else {
        btn.style.display = 'none';
    }
}

async function deleteSelectedRows() {
    if (selectedRows.size === 0) return;

    if (!confirm(`Bạn có chắc muốn xóa ${selectedRows.size} dòng đã chọn?`)) return;

    setStatus('Đang xóa các dòng đã chọn...');

    const rowsToDelete = Array.from(selectedRows).sort((a, b) => b - a); // Delete from bottom to top
    let successCount = 0;

    for (const idx of rowsToDelete) {
        const row = tableData[idx];
        try {
            const response = await fetch('/api/data', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(row)
            });

            const result = await response.json();
            if (result.success) {
                successCount++;
            }
        } catch (error) {
            console.error('Error deleting row:', error);
        }
    }

    showToast(`Đã xóa ${successCount}/${rowsToDelete.length} dòng`, successCount === rowsToDelete.length ? 'success' : 'error');
    await loadData();
    setStatus('Sẵn sàng');
}

// ================== Search/Filter ==================
function filterTable() {
    const searchValue = document.getElementById('searchInput').value.toLowerCase();
    const rows = document.querySelectorAll('#tableBody tr');
    let visibleCount = 0;

    rows.forEach(row => {
        const text = row.textContent.toLowerCase();
        const visible = text.includes(searchValue);
        row.style.display = visible ? '' : 'none';
        if (visible) visibleCount++;
    });

    document.getElementById('totalRows').textContent = searchValue ? `${visibleCount}/${tableData.length}` : tableData.length;
}

// ================== Utility Functions ==================
function formatCellValue(value) {
    if (value === null || value === undefined) return '';

    let strValue = String(value).trim();

    if (strValue.startsWith('{') || strValue.startsWith('[')) {
        try {
            const parsed = JSON.parse(strValue);

            if (parsed && typeof parsed === 'object') {
                if ('Url' in parsed && 'LinkText' in parsed) {
                    if (parsed.Url) {
                        const text = parsed.LinkText || 'Link';
                        return `<a href="${escapeHtml(parsed.Url)}" target="_blank" class="cell-link">${escapeHtml(text)}</a>`;
                    }
                    return '';
                }

                const values = Object.values(parsed).filter(v => v !== '' && v !== null);
                if (values.length === 0) return '';
                return escapeHtml(values.join(', '));
            }

            if (Array.isArray(parsed)) {
                const values = parsed.filter(v => v !== '' && v !== null);
                return escapeHtml(values.join(', '));
            }
        } catch (e) { }
    }

    return escapeHtml(strValue);
}

function getEditableValue(value) {
    if (value === null || value === undefined) return '';
    return String(value);
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function updateRowCount() {
    document.getElementById('totalRows').textContent = tableData.length;
}

function setStatus(message) {
    document.getElementById('statusMessage').textContent = message;
}

function showToast(message, type = 'success') {
    const toast = document.getElementById('toast');
    const toastMessage = document.getElementById('toastMessage');
    const toastIcon = document.getElementById('toastIcon');

    toast.className = 'toast';
    toast.classList.add(type);

    toastIcon.textContent = type === 'success' ? '✓' : '✕';
    toastMessage.textContent = message;

    toast.classList.add('show');

    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}

// ================== Keyboard Navigation ==================
document.addEventListener('keydown', (e) => {
    const selectedCell = document.querySelector('.cell.selected');
    if (!selectedCell || selectedCell.classList.contains('editing')) return;

    const rowIndex = parseInt(selectedCell.dataset.row);
    const colIndex = parseInt(selectedCell.dataset.col);
    let nextCell = null;

    switch (e.key) {
        case 'ArrowUp':
            nextCell = document.querySelector(`td[data-row="${rowIndex - 1}"][data-col="${colIndex}"]`);
            break;
        case 'ArrowDown':
            nextCell = document.querySelector(`td[data-row="${rowIndex + 1}"][data-col="${colIndex}"]`);
            break;
        case 'ArrowLeft':
            nextCell = document.querySelector(`td[data-row="${rowIndex}"][data-col="${colIndex - 1}"]`);
            break;
        case 'ArrowRight':
            nextCell = document.querySelector(`td[data-row="${rowIndex}"][data-col="${colIndex + 1}"]`);
            break;
        case 'Enter':
        case 'F2':
            e.preventDefault();
            startEdit(selectedCell);
            return;
        case 'Delete':
            e.preventDefault();
            // Clear cell content
            const input = selectedCell.querySelector('.cell-input');
            input.value = '';
            endEdit(input);
            return;
    }

    if (nextCell) {
        e.preventDefault();
        selectCell(nextCell);
    }
});

// Save on Ctrl+S
document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        const selectedCell = document.querySelector('.cell.selected');
        if (selectedCell) {
            const rowIndex = parseInt(selectedCell.dataset.row);
            saveRow(rowIndex);
        }
    }
});

// ================== Excel Export/Import ==================
function exportExcel() {
    setStatus('Đang xuất Excel...');
    showToast('Đang tải file Excel...', 'success');

    // Create download link
    const link = document.createElement('a');
    link.href = '/api/export';
    link.click();

    setTimeout(() => {
        setStatus('Sẵn sàng');
    }, 2000);
}

function downloadTemplate() {
    setStatus('Đang tải template...');
    showToast('Đang tải file template...', 'success');

    // Create download link
    const link = document.createElement('a');
    link.href = '/api/template';
    link.click();

    setTimeout(() => {
        setStatus('Sẵn sàng');
    }, 2000);
}

function triggerImport() {
    document.getElementById('importFile').click();
}

async function importExcel(input) {
    const file = input.files[0];
    if (!file) return;

    console.log('[IMPORT] File selected:', file.name, file.size, 'bytes');
    setStatus('Đang nhập dữ liệu từ Excel...');
    showToast('Đang xử lý file...', 'success');

    const formData = new FormData();
    formData.append('file', file);

    try {
        console.log('[IMPORT] Sending request to server...');
        const response = await fetch('/api/import', {
            method: 'POST',
            body: formData
        });

        console.log('[IMPORT] Response status:', response.status);
        const result = await response.json();
        console.log('[IMPORT] Response data:', result);

        if (result.success) {
            let message = '';
            if (result.added > 0) {
                message += `Đã thêm: ${result.added} dòng. `;
            }
            if (result.updated > 0) {
                message += `Đã cập nhật: ${result.updated} dòng. `;
            }
            if (result.skipped > 0) {
                message += `Bỏ qua: ${result.skipped} dòng.`;
            }
            if (!message) {
                message = 'Không có dữ liệu để nhập.';
            }

            showToast(message, 'success');
            setStatus(message);

            // Reload data to show changes
            await loadData();
        } else {
            console.error('[IMPORT] Error:', result.error);
            showToast(result.error || 'Lỗi nhập dữ liệu', 'error');
            setStatus('Lỗi nhập dữ liệu');
        }
    } catch (error) {
        console.error('[IMPORT] Exception:', error);
        showToast('Lỗi kết nối đến server', 'error');
        setStatus('Lỗi nhập dữ liệu');
    }

    // Reset file input
    input.value = '';
}