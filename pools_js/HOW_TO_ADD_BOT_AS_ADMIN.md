# Hướng dẫn thêm Bot làm Admin của Channel Telegram

## Cách 1: Qua Telegram Desktop/Web (Khuyến nghị)

### Bước 1: Mở Channel
1. Mở Telegram (Desktop, Web, hoặc Mobile)
2. Tìm và mở channel "New_Gems_Dashboard"

### Bước 2: Vào Settings
1. Click vào tên channel ở đầu trang (hoặc icon channel)
2. Chọn **"Manage Channel"** hoặc **"Channel Info"** (Quản lý kênh / Thông tin kênh)

### Bước 3: Thêm Administrator
1. Chọn **"Administrators"** (Quản trị viên)
2. Click **"Add Administrator"** (Thêm quản trị viên)
3. Tìm bot username của bạn (ví dụ: `@your_bot_username`)
   - Nếu không nhớ username, có thể tìm trong BotFather hoặc logs
4. Click vào bot để chọn

### Bước 4: Cấp quyền
**QUAN TRỌNG**: Đảm bảo bật các quyền sau:
- ✅ **Post Messages** (Đăng tin nhắn) - **BẮT BUỘC**
- ✅ **Edit Messages** (Chỉnh sửa tin nhắn) - Tùy chọn
- ✅ **Delete Messages** (Xóa tin nhắn) - Tùy chọn

### Bước 5: Lưu
1. Click **"Save"** hoặc **"Done"**
2. Bot đã được thêm làm admin!

---

## Cách 2: Qua Telegram Mobile (iOS/Android)

### Bước 1: Mở Channel
1. Mở app Telegram
2. Tìm và mở channel "New_Gems_Dashboard"

### Bước 2: Vào Settings
1. Tap vào tên channel ở đầu trang
2. Chọn **"Edit"** (Chỉnh sửa) hoặc icon ⚙️
3. Scroll xuống và chọn **"Administrators"** (Quản trị viên)

### Bước 3: Thêm Administrator
1. Tap **"Add Administrator"** (Thêm quản trị viên)
2. Tìm bot username của bạn
3. Tap vào bot để chọn

### Bước 4: Cấp quyền
Đảm bảo bật:
- ✅ **Post Messages** - **BẮT BUỘC**

### Bước 5: Lưu
1. Tap **"Save"** hoặc **"Done"**
2. Xong!

---

## Cách 3: Qua BotFather (Nếu channel là Public)

Nếu channel là public, bạn có thể:
1. Mở BotFather (@BotFather)
2. Gửi `/mybots`
3. Chọn bot của bạn
4. Chọn **"API Token"** để lấy token (nếu cần)
5. Sau đó thêm bot vào channel như Cách 1 hoặc 2

---

## Kiểm tra Bot Username

Nếu không nhớ bot username:
1. Mở BotFather (@BotFather)
2. Gửi `/mybots`
3. Chọn bot của bạn
4. Bot username sẽ hiển thị ở đây

Hoặc:
1. Gửi `/start` cho bot
2. Bot username sẽ hiển thị trong thông báo

---

## Test sau khi thêm

Sau khi thêm bot làm admin:

1. **Test thủ công**: Gửi `/portfolio` cho bot trong chat riêng
2. **Kiểm tra tự động**: Đợi bot tự động gửi report (sau 5 giây khi khởi động)

Nếu vẫn không nhận được:
- Kiểm tra lại quyền "Post Messages" đã được bật
- Kiểm tra channel ID trong `all-dex.env` có đúng không
- Xem logs: `tail -f pools_js/logs/bot.out.log`

---

## Lưu ý quan trọng

1. **Bot phải là Administrator**, không chỉ là member
2. **Quyền "Post Messages" là bắt buộc** - không có quyền này bot không thể gửi message
3. **Channel ID**: Đảm bảo channel ID trong `all-dex.env` đúng
   - Hiện tại: `Dashboard_channel_id=-1003502670290`
   - Để kiểm tra: Forward message từ channel đến @userinfobot

---

## Troubleshooting

### Lỗi "chat not found"
- Bot chưa được thêm vào channel
- Bot không phải admin
- Channel ID sai

### Bot không gửi được message
- Kiểm tra quyền "Post Messages" đã được bật
- Kiểm tra bot có phải admin không
- Thử gửi message thủ công từ bot đến channel

### Không tìm thấy bot username
- Kiểm tra trong BotFather: `/mybots`
- Đảm bảo bot đã được tạo và active
