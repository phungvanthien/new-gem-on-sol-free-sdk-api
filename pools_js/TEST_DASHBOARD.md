# Hướng dẫn thêm Bot vào Channel Dashboard

## Vấn đề
Bot không thể gửi portfolio report đến channel "New_Gems_Dashboard" vì bot chưa được thêm vào channel.

## Giải pháp

### Bước 1: Lấy Bot Username
Bot username có thể được tìm trong logs hoặc bằng cách:
- Gửi `/start` cho bot trong Telegram
- Bot username sẽ hiển thị trong thông báo

### Bước 2: Thêm Bot vào Channel
1. Mở channel "New_Gems_Dashboard" trong Telegram
2. Vào **Channel Settings** (Cài đặt kênh)
3. Chọn **Administrators** (Quản trị viên)
4. Chọn **Add Administrator** (Thêm quản trị viên)
5. Tìm và chọn bot username của bạn
6. **Quan trọng**: Đảm bảo bot có quyền **Post Messages** (Đăng tin nhắn)

### Bước 3: Kiểm tra Channel ID
Channel ID hiện tại trong `all-dex.env`:
```
Dashboard_channel_id=-1003502670290
```

Nếu channel ID không đúng, bạn có thể:
1. Forward một message từ channel đến bot @userinfobot
2. Bot sẽ trả về channel ID

### Bước 4: Test
Sau khi thêm bot vào channel, bạn có thể:
1. Gửi `/portfolio` cho bot để test
2. Hoặc đợi bot tự động gửi report sau 5 giây khi khởi động

## Lưu ý
- Bot phải là **Administrator** của channel, không chỉ là member
- Bot phải có quyền **Post Messages**
- Channel phải là **Public** hoặc bot phải được thêm với quyền đầy đủ
