# Database Backup

[Database Backup](../../.github/workflows/backup.yml) chạy mỗi ngày lúc 02:00 giờ Việt Nam và tạo dump của các schema `api`, `payment`, `notification`, `ai` trên cả staging và production. R2 giữ dump 30 ngày. Xem [Setup R2 backup](../infra/cloud.md#r2-backup-lead) để tạo bucket và cấu hình GitHub Environment `backup`.

## Chạy backup manual

Vào **Actions → Database Backup → Run workflow**, chọn nhánh `develop` và môi trường cần backup. Chọn `both` để chạy cho cả hai. Khi job xanh, mở **Summary** để lấy đường dẫn file dump.

## Restore local

1. Trong **Summary** của lần backup thành công, lấy đường dẫn file `.dump` đúng môi trường. Nếu đang xử lý sự cố, chọn bản gần nhất trước khi mất dữ liệu.
2. Vào **Cloudflare → R2 Object Storage**, mở bucket ghi ở biến `R2_BUCKET` của GitHub Environment `backup`. Tìm file theo đường dẫn vừa lấy rồi chọn **⋯ → Download**. [Hướng dẫn tải file của Cloudflare](https://developers.cloudflare.com/r2/objects/download-objects/#download-via-dashboard)
3. Bật Docker. Từ gốc repo, chạy lệnh dưới đây với đường dẫn file vừa tải. [Cài Docker nếu chưa có](https://docs.docker.com/get-docker/)

```bash
bash docker/postgres/restore-backup.sh "/path/to/backup.dump"
```

Script tạo một Postgres 17 riêng trên máy, cài `btree_gist` và `pg_trgm` rồi nạp dump vào `cinema_restore`. Dump chỉ chứa schema của các dịch vụ nên extension dùng cho constraint chống trùng lịch và chỉ mục tìm tên phim cần có sẵn khi restore. Khi chạy xong, dùng lệnh `docker exec` mà script in ra để mở `psql`. Chạy `\dn` để xem schema, `\dt api.*` để xem bảng của API, rồi kiểm tra dữ liệu và migration theo mốc backup. Gõ `\q` để thoát và dùng lệnh `docker stop` mà script in ra để dọn container.

## Restore trên cloud

- **Xóa nhầm dữ liệu.** Restore vào Postgres local, đối chiếu rồi chép lại đúng các dòng bị mất. Thực hiện trong một transaction để kiểm trước khi commit.
- **Mất cả database.** Lead dừng ghi từ mọi backend, lưu bản dump hiện tại nếu còn truy cập được, rồi restore vào DB đích mới. Tạo role của các dịch vụ theo [hướng dẫn Supabase](../infra/cloud.md#1-supabase), cài `btree_gist` và `pg_trgm` trước khi restore schema bằng role tương ứng. Kiểm tra dữ liệu, migration và quyền trước khi chuyển `DATABASE_URL` trên Render. Kiểm tra `/health` sau khi chuyển, rồi cập nhật URL backup trên GitHub.

## Khi backup lỗi

- **Dump lỗi.** Kiểm tra `STAGING_DATABASE_URL` hoặc `PRODUCTION_DATABASE_URL` trong GitHub Environment `backup`. Dùng URL quản trị qua Session pooler và kiểm tra đủ bốn schema. Thiếu schema nào thì dump cũng dừng.
- **Upload lỗi.** Kiểm tra R2 token có quyền ghi vào bucket được đặt trong `R2_BUCKET`, cặp key có khớp token và `R2_ACCOUNT_ID` có đúng account. Sau khi sửa config, chạy lại backup cho môi trường bị lỗi.

Diễn tập bằng bản staging từ R2. Ghi lại file đã dùng, thời gian restore và kết quả kiểm tra. Lặp lại ở Sprint 5 trước khi nộp bài.
