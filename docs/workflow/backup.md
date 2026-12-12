# Sao lưu và khôi phục database

[Database Backup](../../.github/workflows/backup.yml) sao lưu ba schema `api`, `payment` và `notification` của staging và production. Workflow chạy hằng ngày lúc 02:00 giờ Việt Nam. R2 giữ bản dump 30 ngày.

## Tạo bản backup

Vào **Actions → Database Backup → Run workflow**, chọn nhánh `develop` và môi trường cần sao lưu. Chọn `both` để sao lưu cả hai. Khi job xanh, mở **Summary** để lấy đường dẫn file dump.

## Restore trên máy

1. Trong **Summary** của lần backup thành công, lấy đường dẫn file `.dump` đúng môi trường. Nếu đang xử lý sự cố, chọn bản gần nhất trước khi mất dữ liệu.
2. Vào **Cloudflare → R2 Object Storage**, mở bucket ghi ở biến `R2_BUCKET` của GitHub Environment `backup`. Tìm file theo đường dẫn vừa lấy rồi chọn **⋯ → Download**. [Hướng dẫn tải file của Cloudflare](https://developers.cloudflare.com/r2/objects/download-objects/#download-via-dashboard)
3. Bật Docker. Từ gốc repo, chạy lệnh dưới đây với đường dẫn file vừa tải. [Cài Docker nếu chưa có](https://docs.docker.com/get-docker/)

```bash
bash docker/postgres/restore-backup.sh "/path/to/backup.dump"
```

Script tạo một Postgres 17 riêng trên máy và nạp dump vào `cinema_restore`. Khi chạy xong, dùng lệnh `docker exec` mà script in ra để mở `psql`. Chạy `\dn` để xem schema, `\dt api.*` để xem bảng của API, rồi kiểm tra dữ liệu và migration theo mốc backup. Gõ `\q` để thoát và dùng lệnh `docker stop` mà script in ra để dọn container.

## Khôi phục dữ liệu trên cloud

- **Xóa nhầm dữ liệu.** Restore vào Postgres local, đối chiếu rồi chép lại đúng các dòng bị mất. Thực hiện trong một transaction để kiểm trước khi commit.
- **Mất cả database.** Lead dừng ghi từ ba backend, lưu bản dump hiện tại nếu còn truy cập được, rồi restore vào DB đích mới. Tạo ba role dịch vụ theo [hướng dẫn Supabase](../setup/cloud.md#1-supabase) và restore schema bằng role tương ứng. Kiểm tra dữ liệu, migration và quyền trước khi chuyển `DATABASE_URL` trên Render. Kiểm tra `/health` sau khi chuyển, rồi cập nhật URL backup trên GitHub.

## Khi backup lỗi

- **Dump lỗi.** Kiểm tra `STAGING_DATABASE_URL` hoặc `PRODUCTION_DATABASE_URL` trong GitHub Environment `backup`. Dùng URL quản trị qua Session pooler và kiểm tra đủ ba schema.
- **Upload lỗi.** Kiểm tra quyền ghi của `R2_ACCESS_KEY_ID` và `R2_SECRET_ACCESS_KEY`, cùng hai biến `R2_ACCOUNT_ID` và `R2_BUCKET`. Sửa xong, chạy lại backup cho môi trường bị lỗi.

Diễn tập bằng bản staging từ R2. Ghi lại file đã dùng, thời gian restore và kết quả kiểm tra. Lặp lại ở Sprint 5 trước khi nộp bài.
