from flask import Flask, render_template, request, jsonify, redirect, url_for, flash
from flask_login import LoginManager, UserMixin, login_user, logout_user, login_required, current_user
from flask_bcrypt import Bcrypt
import requests
import sys
import io
from functools import wraps

# Fix Windows console encoding for Vietnamese
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding='utf-8', errors='replace')

app = Flask(__name__)
app.secret_key = 'antigravity_secret_key_change_this_later' # In production, use a strong random key
bcrypt = Bcrypt(app)

# AppSheet API Configuration
APP_ID = "4b85656f-f146-4ff8-a4ed-e40e79d6d209"
API_KEY = "V2-HEb3x-7fqW5-05Obh-yfIw1-JS6GA-QCeHY-2LSzz-yZEpu"
TABLE = "GKHL"
USER_TABLE = "Users"

BASE_URL = f"https://api.appsheet.com/api/v2/apps/{APP_ID}/tables/{TABLE}/Action"
USER_URL = f"https://api.appsheet.com/api/v2/apps/{APP_ID}/tables/{USER_TABLE}/Action"

HEADERS = {
    "ApplicationAccessKey": API_KEY,
    "Content-Type": "application/json"
}

# Key field names
KEY_FIELD = "Mã DMS"
USER_KEY_FIELD = "username"

# Flask-Login Configuration
login_manager = LoginManager()
login_manager.login_view = 'login'
login_manager.init_app(app)

class User(UserMixin):
    def __init__(self, user_data):
        self.id = user_data.get(USER_KEY_FIELD)
        self.username = user_data.get(USER_KEY_FIELD)
        self.role = user_data.get('role', 'user').lower()
        self.full_name = user_data.get('full_name', '')
        self.raw_data = user_data

@login_manager.user_loader
def load_user(username):
    try:
        # Fetch user from AppSheet
        result = call_appsheet_api("Find", table=USER_TABLE)
        if isinstance(result, list):
            for u in result:
                if str(u.get(USER_KEY_FIELD)) == str(username):
                    return User(u)
    except Exception as e:
        print(f"[AUTH] Error loading user: {str(e)}")
    return None

def admin_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if not current_user.is_authenticated or current_user.role != 'admin':
            return jsonify({"success": False, "error": "Bạn không có quyền thực hiện hành động này"}), 403
        return f(*args, **kwargs)
    return decorated_function

def sanitize_row_data(row_data):
    """
    Sanitize row data before sending to AppSheet API.
    Handles URL columns that may contain empty JSON objects like {"Url":"","LinkText":""}.
    """
    if not isinstance(row_data, dict):
        return row_data
    
    sanitized = {}
    for key, value in row_data.items():
        if isinstance(value, str) and value.startswith('{') and '"Url"' in value:
            try:
                import json
                parsed = json.loads(value)
                if isinstance(parsed, dict) and 'Url' in parsed:
                    url = str(parsed.get('Url', '')).strip()
                    if not url:
                        sanitized[key] = ''
                        continue
                    else:
                        sanitized[key] = url
                        continue
            except:
                pass
        
        elif isinstance(value, dict) and 'Url' in value:
            url = str(value.get('Url', '')).strip()
            if not url:
                sanitized[key] = ''
                continue
            else:
                sanitized[key] = url
                continue
        
        sanitized[key] = value
    
    return sanitized


def call_appsheet_api(action, rows=None, selector=None, table=TABLE):
    """Helper function to call AppSheet API"""
    payload = {
        "Action": action,
        "Properties": {
            "Locale": "vi-VN"
        }
    }
    
    if rows:
        sanitized_rows = [sanitize_row_data(row) for row in rows]
        payload["Rows"] = sanitized_rows
    if selector:
        payload["Properties"]["Selector"] = selector
    
    url = USER_URL if table == USER_TABLE else BASE_URL
    
    print(f"[API] Table: {table}, Action: {action}")
    response = requests.post(url, json=payload, headers=HEADERS)
    
    try:
        result = response.json()
        return result
    except Exception as e:
        print(f"[API] Error decoding JSON: {str(e)}")
        print(f"[API] Status Code: {response.status_code}")
        print(f"[API] Raw Response: {response.text}")
        # Return a structured error so the caller can handle it
        return {"Error": f"API returned non-JSON response (Status {response.status_code})"}


@app.route('/login', methods=['GET', 'POST'])
def login():
    if current_user.is_authenticated:
        return redirect(url_for('index'))
    
    if request.method == 'POST':
        username = request.form.get('username')
        password = request.form.get('password')
        
        # Hardcoded fallback users (when API fails)
        # This is a temporary solution until AppSheet Users API access is configured
        FALLBACK_USERS = [
            {
                "username": "HL00630",
                "password": "Huuly2003",
                "email": "huuly.mn@hoalnhpharma.com.vn",
                "full_name": "Nguyễn Hữu Lý",
                "phone": "0339553934",
                "role": "admin",
                "status": "1"
            },
            {
                "username": "admin",
                "password": "admin123",
                "email": "admin@gkhl.com",
                "full_name": "Administrator",
                "phone": "",
                "role": "admin",
                "status": "1"
            }
        ]
        
        # Try to fetch users from AppSheet API
        result = call_appsheet_api("Find", table=USER_TABLE)
        print(f"[DEBUG] Fetch users result type: {type(result)}")
        
        # Use fallback if API returns empty or error
        if not isinstance(result, list) or len(result) == 0:
            print(f"[DEBUG] API returned empty, using fallback users")
            result = FALLBACK_USERS
        
        print(f"[DEBUG] Found {len(result)} users")
        for u in result:
            fetched_username = str(u.get(USER_KEY_FIELD)).strip()
            print(f"[DEBUG] Checking user: '{fetched_username}' vs '{username}'")
            if fetched_username == str(username).strip():
                stored_pw = str(u.get('password', '')).strip()
                print(f"[DEBUG] Password match: {stored_pw == str(password).strip()}")
                if stored_pw == str(password).strip():
                    # Check if user is active (status = 1)
                    user_status = str(u.get('status', '1')).strip()
                    print(f"[DEBUG] User status: {user_status}")
                    if user_status != '1':
                        flash('Tài khoản đã bị ngừng hoạt động. Vui lòng liên hệ Admin.', 'error')
                        return render_template('login.html')
                    
                    user_obj = User(u)
                    login_user(user_obj)
                    print(f"[DEBUG] Login successful for {username}")
                    return redirect(url_for('index'))
                    
        flash('Sai tài khoản hoặc mật khẩu', 'error')
    
    return render_template('login.html')

@app.route('/logout')
@login_required
def logout():
    logout_user()
    return redirect(url_for('login'))

@app.route('/')
@login_required
def index():
    return render_template('index.html')

@app.route('/admin/users')
@login_required
@admin_required
def admin_users():
    return render_template('admin_users.html')

@app.route('/api/auth/me')
@login_required
def get_me():
    return jsonify({
        "username": current_user.username,
        "role": current_user.role,
        "full_name": current_user.full_name
    })

# --- DATA API ---

@app.route('/api/data', methods=['GET'])
@login_required
def get_data():
    try:
        result = call_appsheet_api("Find")
        return jsonify({"success": True, "data": result})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

@app.route('/api/data', methods=['POST'])
@login_required
@admin_required
def add_data():
    try:
        row_data = request.json
        if KEY_FIELD not in row_data or not row_data[KEY_FIELD]:
            return jsonify({"success": False, "error": f"Thiếu trường {KEY_FIELD}"})
        
        result = call_appsheet_api("Add", rows=[row_data])
        if isinstance(result, dict) and 'Error' in result:
            return jsonify({"success": False, "error": result.get('Error')})
        
        return jsonify({"success": True, "data": result})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

@app.route('/api/data', methods=['PUT'])
@login_required
@admin_required
def update_data():
    try:
        row_data = request.json
        if KEY_FIELD not in row_data or not row_data[KEY_FIELD]:
            return jsonify({"success": False, "error": f"Thiếu trường {KEY_FIELD}"})
        
        if 'Row ID' not in row_data or not row_data['Row ID']:
            return jsonify({"success": False, "error": "Thiếu Row ID. Vui lòng tải lại trang."})
        
        result = call_appsheet_api("Edit", rows=[row_data])
        if isinstance(result, dict) and ('Error' in result or 'detail' in result):
            error_msg = result.get('Error') or result.get('detail')
            return jsonify({"success": False, "error": error_msg})
        
        return jsonify({"success": True, "data": result})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

@app.route('/api/data', methods=['DELETE'])
@login_required
@admin_required
def delete_data():
    try:
        row_data = request.json
        result = call_appsheet_api("Delete", rows=[row_data])
        if isinstance(result, dict) and 'Error' in result:
            return jsonify({"success": False, "error": result.get('Error')})
        return jsonify({"success": True, "data": result})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

# --- USER MANAGEMENT API ---

@app.route('/api/users', methods=['GET'])
@login_required
@admin_required
def get_users():
    try:
        result = call_appsheet_api("Find", table=USER_TABLE)
        return jsonify({"success": True, "data": result})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

@app.route('/api/users', methods=['POST', 'PUT'])
@login_required
@admin_required
def save_user():
    try:
        user_data = request.json
        action = "Add" if request.method == 'POST' else "Edit"
        
        if USER_KEY_FIELD not in user_data or not user_data[USER_KEY_FIELD]:
            return jsonify({"success": False, "error": f"Thiếu {USER_KEY_FIELD}"})
            
        # Set default status to 1 (Active) if not present
        if 'status' not in user_data:
            user_data['status'] = '1'
            
        result = call_appsheet_api(action, rows=[user_data], table=USER_TABLE)
        
        if isinstance(result, dict) and 'Error' in result:
            return jsonify({"success": False, "error": result.get('Error')})
            
        return jsonify({"success": True, "data": result})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

@app.route('/api/users', methods=['DELETE'])
@login_required
@admin_required
def delete_user():
    try:
        user_data = request.json
        result = call_appsheet_api("Delete", rows=[user_data], table=USER_TABLE)
        if isinstance(result, dict) and 'Error' in result:
            return jsonify({"success": False, "error": result.get('Error')})
        return jsonify({"success": True, "data": result})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

# --- EXCEL / TEMPLATE ---

@app.route('/api/export', methods=['GET'])
@login_required
def export_excel():
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from io import BytesIO
    from flask import send_file
    from datetime import datetime
    
    try:
        data = call_appsheet_api("Find")
        wb = Workbook()
        ws = wb.active
        ws.title = "GKHL"
        
        # Use COLUMN_ORDER from original file
        COLUMN_ORDER = [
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
        ]
        
        header_font = Font(bold=True, color="FFFFFF")
        header_fill = PatternFill(start_color="4F46E5", end_color="4F46E5", fill_type="solid")
        header_alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        thin_border = Border(left=Side(style='thin'), right=Side(style='thin'), top=Side(style='thin'), bottom=Side(style='thin'))
        
        for col_idx, col_name in enumerate(COLUMN_ORDER, 1):
            cell = ws.cell(row=1, column=col_idx, value=col_name)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = header_alignment
            cell.border = thin_border
            ws.column_dimensions[cell.column_letter].width = max(15, len(col_name) + 2)
        
        if isinstance(data, list):
            for row_idx, row in enumerate(data, 2):
                for col_idx, col_name in enumerate(COLUMN_ORDER, 1):
                    value = row.get(col_name, '')
                    cell = ws.cell(row=row_idx, column=col_idx, value=value)
                    cell.border = thin_border
        
        ws.freeze_panes = 'A2'
        output = BytesIO()
        wb.save(output)
        output.seek(0)
        
        filename = f"GKHL_Export_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
        return send_file(output, mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', as_attachment=True, download_name=filename)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

@app.route('/api/template', methods=['GET'])
@login_required
@admin_required
def download_template():
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from io import BytesIO
    from flask import send_file
    from datetime import datetime
    
    try:
        wb = Workbook()
        ws = wb.active
        ws.title = "GKHL Template"
        
        COLUMN_ORDER = [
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
        ]
        
        header_font = Font(bold=True, color="FFFFFF")
        header_fill = PatternFill(start_color="3B82F6", end_color="3B82F6", fill_type="solid")
        header_alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        thin_border = Border(left=Side(style='thin'), right=Side(style='thin'), top=Side(style='thin'), bottom=Side(style='thin'))
        
        for col_idx, col_name in enumerate(COLUMN_ORDER, 1):
            cell = ws.cell(row=1, column=col_idx, value=col_name)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = header_alignment
            cell.border = thin_border
            ws.column_dimensions[cell.column_letter].width = max(15, len(col_name) + 2)
        
        ws.freeze_panes = 'A2'
        output = BytesIO()
        wb.save(output)
        output.seek(0)
        
        filename = f"GKHL_Template_{datetime.now().strftime('%Y%m%d')}.xlsx"
        return send_file(output, mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', as_attachment=True, download_name=filename)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})

@app.route('/api/import', methods=['POST'])
@login_required
@admin_required
def import_excel():
    from openpyxl import load_workbook
    try:
        if 'file' not in request.files:
            return jsonify({"success": False, "error": "Không có file được upload"})
        
        file = request.files['file']
        wb = load_workbook(file, data_only=True)
        ws = wb.active
        
        headers = [cell.value.strip() if cell.value else None for cell in ws[1]]
        
        existing_data = call_appsheet_api("Find")
        existing_records = {str(row.get(KEY_FIELD)).strip(): row.get('Row ID') for row in existing_data if row.get(KEY_FIELD) and row.get('Row ID')}
        
        rows_to_add = []
        rows_to_update = []
        
        for row_idx in range(2, ws.max_row + 1):
            row_data = {headers[col_idx]: str(cell.value).strip() if cell.value is not None else '' for col_idx, cell in enumerate(ws[row_idx]) if col_idx < len(headers) and headers[col_idx]}
            key_value = row_data.get(KEY_FIELD, '').strip()
            if not key_value: continue
            
            if key_value in existing_records:
                row_data['Row ID'] = existing_records[key_value]
                rows_to_update.append(row_data)
            else:
                rows_to_add.append(row_data)
        
        added_count = 0
        updated_count = 0
        if rows_to_add:
            result = call_appsheet_api("Add", rows=rows_to_add)
            added_count = len(rows_to_add) # AppSheet usually processes all or fails
        if rows_to_update:
            result = call_appsheet_api("Edit", rows=rows_to_update)
            updated_count = len(rows_to_update)
            
        return jsonify({"success": True, "added": added_count, "updated": updated_count})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})


if __name__ == '__main__':
    app.run(debug=True, port=5000)
