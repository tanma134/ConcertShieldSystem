# ConcertShield — Báo cáo refactor CSS (chữ xám, trạng thái, dropdown)

Phạm vi: `frontend/src`. Không đổi logic nghiệp vụ, layout, spacing, font. Build: `✓` sau mỗi nhóm.

---

## 1. File thay đổi

### Thêm mới (3)

| File | Vai trò |
|---|---|
| `src/styles/tokens.css` | **Nguồn sự thật duy nhất** cho màu chữ & trạng thái tương tác |
| `src/styles/interactive.css` | Bộ quy tắc hover → focus-visible → active → disabled dùng chung |
| `src/styles/dropdown.css` | Bộ style `select` + `.dropdown*` dùng chung |

Thứ tự import trong `src/main.jsx` (bắt buộc — token phải có trước mọi CSS component):

```js
import './styles/tokens.css'
import './index.css'
import './styles/interactive.css'
import './styles/dropdown.css'
import App from './App.jsx'
```

### Sửa (106)

- **66 file CSS**: 63 file có sẵn + chỉnh 3 file theme; thay ~900 khai báo `color:` xám bằng token, chuẩn hoá focus, hover, disabled, transition, xoá select/dropdown trùng.
- **40 file JSX/JS**: ~310 giá trị `style={{ color: '#...' }}` inline đổi sang `var(--text-*)`; 2 file menu (Header, AdminNotificationBell) chuyển sang markup `.dropdown__item`.

### Xoá

- Không xoá file. Xoá **khối CSS trùng lặp trong file**:
  - Base select + hover/focus/option: `theme-dark.css` (khối "Universal Modern Select Dropdown"), `VoucherManagementPage.css`, `fraudRisk.css`, `kycAdmin.css`, `TicketDisputeDetailPage.css`, v.v.
  - `select option` riêng lẻ ở `GovernancePanel.css`, `AdminPages.css`, `TicketStatusHistoryPage.css`, `ChangeSeatSelectionModal.css`, `RefundReconciliationPage.css`, `ViewGateAssignmentPage.css`.
  - Item CSS của menu tài khoản (`Header.css`) và rule placeholder trùng ở 9 file.

---

## 2. Bảng token → màu → nơi áp dụng

### Text

| Token | Giá trị | Áp dụng |
|---|---|---|
| `--text-primary` | `#000000` | Tiêu đề, nội dung chính, label — mọi file CSS (≈65 file) |
| `--text-secondary` | `#000000` | Mô tả phụ, metadata |
| `--text-muted` | `#000000` | Gợi ý, chú thích, icon xám |
| `--text-placeholder` | `var(--text-primary)` + `--placeholder-opacity: 0.6` | Placeholder mọi `input/textarea/select` (rule chung ở `interactive.css`) |
| `--text-disabled` | `var(--text-primary)` + `--disabled-opacity: 0.4` | Trạng thái disabled |
| `--text-on-dark` | `#ffffff` | Chữ trên nút màu/tím-hồng hoặc nền tối (7 rule brand-button được khôi phục) |

**Alias** (giữ tên biến cũ để không phải sửa hàng trăm chỗ, nhưng trỏ về token gốc):
`--tb-text*`, `--admin-ink`, `--admin-muted`, `--fr-ink*`, `--kyc-muted`, `--sc-text-muted`, `--inc-text-muted`, `--org-text-muted`, `--auth-text-muted`, `--home-text-muted`, `--muted`, `--text`, `--text-h`, `--kyc-faint`, `--auth-faint`, `--org-faint`.
→ Muốn đổi tông toàn app: chỉ sửa 3 dòng trong `tokens.css`.

### Trạng thái tương tác

| Token | Giá trị | Ý nghĩa |
|---|---|---|
| `--state-hover-bg` | `rgba(124, 58, 237, 0.08)` | Nền hover (một bước nhẹ) |
| `--state-hover-border` | `#a855f7` | Viền hover |
| `--state-hover-ink` | `var(--text-primary)` | Màu chữ hover |
| `--state-active-bg` | `rgba(124, 58, 237, 0.16)` | Nền active (đậm hơn hover một bước) |
| `--state-focus-ring` | `#7e22ce` | Màu ring keyboard |
| `--state-focus-ring-width` / `-offset` | `2px` / `2px` | Outline ring |
| `--state-transition` | `150ms ease` | Thời lượng chuyển trạng thái |

### Dropdown / select

| Token | Giá trị |
|---|---|
| `--dropdown-bg` / `--dropdown-border` / `--dropdown-radius` / `--dropdown-shadow` | `#fff` / `#ddc9f1` / `14px` / `0 24px 48px -20px rgba(76,45,120,.35)` |
| `--dropdown-item-ink` / `-hover-bg` / `-active-bg` | `--text-primary` / `--state-hover-bg` / `--state-active-bg` |
| `--select-bg` / `--select-border` / `--select-ink` / `--select-chevron` | `#fff` / `#d8b4fe` / `--text-primary` / SVG chevron tím |

---

## 3. Quy tắc hover / focus / active / disabled

`src/styles/interactive.css` — **thứ tự bắt buộc**: base → hover → focus-visible → active → disabled.

- **Mặc định tự áp** cho `a, button, input, select, textarea, summary, [role=button|menuitem|tab], [tabindex]` (transition + `:focus-visible` ring).
- **Muốn hover/active đổi nền**: thêm class `interactive`.
  ```jsx
  <button className="interactive" type="button">Lưu</button>
  ```
  - hover → `--state-hover-bg`
  - active → `--state-active-bg` + `transform: scale(0.98)`
  - disabled / `aria-disabled` → `cursor: not-allowed`, `opacity: .4`, không phản hồi hover/active
- **Focus**: chỉ dùng `:focus-visible`, ring `2px solid var(--state-focus-ring)`, offset `2px`. Không còn rule `:focus` trần nào (đã kiểm tra: 0). Hai chỗ `outline: none` còn lại là **có chủ đích** — input trong khung composite, ring do `:focus-within` của khung vẽ (`kyc-input-unit`, `organizer-input-box`).
- **Ngoại lệ hợp lệ** (giữ màu riêng vì mang nghĩa, không phải "affordance hover"): hover đỏ/amber/xanh (danger/warning/success), nút brand đặc (`#7e22ce`, gradient), nút trắng trên nền brand. Đây là các nút đổi nền cả khối, không dùng `--state-hover-bg`.
- **Transition**: 189 khai báo đã đổi `0.15s / 0.2s / 160ms…` → `var(--state-transition)` (150ms). Các transition theo thuộc tính khác (`width`, `transform` trang trí, `opacity` fade) giữ nguyên vì không phải trạng thái nút.

---

## 4. Bộ dropdown / select dùng chung

`src/styles/dropdown.css`.

**a) Select native** — 98 thẻ `<select>` tự động dùng base chung (chevron, viền, hover, focus, disabled). Không cần class. Thêm `className="ui-select"` nếu muốn kế thừa rõ ràng.

**b) Menu tự viết** — dùng BEM:

```jsx
<div className="dropdown dropdown--right">           {/* --up, --right, --sm, --lg */}
  <button className="dropdown__trigger">Vai trò</button>
  <div className="dropdown__menu">
    <div className="dropdown__header">Lọc</div>
    <button className="dropdown__item dropdown__item--active">Admin</button>
    <button className="dropdown__item">Staff</button>
    <button className="dropdown__item dropdown__item--disabled">Guest</button>
    <div className="dropdown__empty">Không có</div>
    <div className="dropdown__footer">...</div>
  </div>
</div>
```

- Modifier chỉ để đổi vị trí/kích thước: `--up`, `--right`, `--sm`, `--lg`.
- Modifier riêng của từng panel (rộng, padding) đặt ở file component, **chỉ chứa layout** — ví dụ `Header.css`: `.tb-search-dropdown`, `.tb-notif-dropdown`, `.tb-account-menu`; `AdminNotificationBell.css`: `.admin-notif-dropdown`.
- Đã chuyển: menu tài khoản + gợi ý tìm kiếm (`Header.jsx`), chuông thông báo user (`Header.jsx`) và admin (`AdminNotificationBell.jsx`).

---

## 5. Cần bạn quyết định

### a) Chữ tối trên nền tối (đã giữ nguyên, không tự đổi)

Chỉ còn **một chỗ thật đang render**:

- **`.scanner-hint`** — `src/pages/staff/StaffCheckinTerminalPage.css:410`
  Chữ `#6e6788` trên nền `rgba(12,12,16,.85)` (gần đen). Tương phản rất thấp.
  Gợi ý: đổi `color` sang `var(--text-on-dark)` và giảm opacity ~0.8 — bạn xác nhận thì tôi sửa.

> Ghi chú: `.tb-payment-header` / `.tb-header-content` (`PaymentInfoPage.css`) và `.qf-header` (`QuestionFormPage.css`) từng có nền `rgba(11,11,16,...)` — nhưng **không JSX nào dùng các class này** (CSS chết). Không ảnh hưởng giao diện. Nếu muốn dọn, tôi xoá được.

### b) Nút brand đổi nền cả khối khi hover (giữ màu riêng)

Các nút như `.tb-page-btn:hover` (nền `#7e22ce`), `.admin-view-event-btn:hover`, `.mc-chip:hover` đổi nền cả khối sang tím — đây là hành vi cố ý của ngôn ngữ thị giác, **không** áp `--state-hover-bg` nhạt. Nếu bạn muốn mọi hover đều chỉ "nhích một bước nhạt", tôi chuyển sang token được.

### c) `.interactive` chưa được gắn vào nhiều nút JSX

Bộ rule mặc định đã phủ focus-visible + transition + disabled cho mọi thẻ native. Nhưng hover-nền chỉ áp khi có class `interactive`. Hiện các nút đã có hover riêng (đã chuẩn hoá về token) nên không cần gắn thêm. Nếu muốn tối giản JSX, tôi có thể gắn `interactive` dần cho các nút chưa có hover riêng.

---

## Kiểm chứng

| Kiểm tra | Kết quả |
|---|---|
| `npx vite build` | ✓ mọi lần (lần cuối `built in 1.08s`) |
| Màu chữ xám hard-code còn lại (CSS + JSX) | **0** |
| Rule `:focus` trần còn lại | **0** |
| CSS lỗi ngoặc / artifact `{;` | **0** |
| `npx eslint` trên file đã sửa | **0 lỗi** — Header, KycPage, AuthContext, RequestOrganizerPage, SubmitAppealPage, EditProfilePage, `ekycStatus.js` |
| `npx eslint src --quiet` | 221 lỗi — **đều có sẵn** ở 78 file chưa đụng tới (unused vars, `react-hooks/set-state-in-effect`, `only-export-components`) |

### Ngoài phạm vi CSS nhưng làm cùng đợt

- `src/utils/ekycStatus.js` (mới): map `EkycStatus` backend → nhãn + màu của badge trên Header. **Chưa nộp = đỏ, đã nộp/đã xác thực = xanh**; `Failed` vẫn xanh nhưng nhãn ghi "eKYC Rejected".
- `src/context/authContextValue.js` (mới): tách `AuthContext` + `useAuth` khỏi `AuthContext.jsx` để module provider chỉ export component (yêu cầu Fast Refresh). 42 file import `useAuth` đã trỏ sang file mới; `AuthProvider` vẫn import từ `AuthContext.jsx`.
- `AuthProvider` thêm `refreshUser()` và tự gọi **một lần mỗi phiên** (sau khi credentials sẵn sàng, reset khi login/logout) để lấy `EkycStatus` mới; KycPage gọi thêm ngay sau khi submit → badge đổi màu không cần reload, và không phát sinh request `/auth/me` mỗi lần Header mount.
