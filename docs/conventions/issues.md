# Quy ước issue

## Tiêu đề

Dùng mẫu `[<Component>] <Type>: <summary>`, ví dụ `[Movie] Feat: movie import from TMDB`.

- Dùng `Feat`, `Bug` hoặc `Task` cho `<Type>`. Chọn Issue Type tương ứng trên GitHub là `Feature`, `Bug` hoặc `Task`.
- Chọn `<Component>` theo tính năng cần sửa. Ví dụ, sửa trang phim dùng `[Movie]`. Chọn đúng Component đó trên board.
- Viết tiêu đề bằng tiếng Anh và nội dung bằng tiếng Việt. Giữ các thuật ngữ kỹ thuật khi cần.

| Nhóm | Component |
| --- | --- |
| Nền tảng | `Infra`, `CI`, `API`, `Web` (chỉ phần dùng chung cho nhiều tính năng) |
| Tài khoản và quyền truy cập | `Auth`, `IAM`, `User` |
| Danh mục | `Theater`, `Movie`, `Showtime` |
| Bán vé | `Booking`, `Order`, `Payment`, `Ticket`, `Counter`, `Combo` |
| Vận hành | `Notify`, `Report`, `AI` |

## Tổ chức công việc

- Chia việc sao cho mỗi issue làm được trong một nhánh và một PR.
- Khi PR của một issue đã merge mà cần sửa thêm hoặc phát sinh lỗi, tạo **sub-issue** của issue đó thay vì mở thêm PR cho issue cũ. Mỗi sub-issue có nhánh và PR riêng.
- Sub-issue chỉ một cấp: không tạo sub-issue cho sub-issue. Nếu sub-issue lại phát sinh việc, tạo thêm sub-issue dưới issue gốc.
- Dùng checklist cho các đầu việc nhỏ trong issue.
- Nếu phát hiện vấn đề ở phần khác, mở issue mới và chọn Component tương ứng. Ghi “blocked by” nếu issue hiện tại phải chờ issue mới.
- Có thể mở PR trực tiếp khi phát hành hoặc cập nhật một dependency. Các chỉnh sửa nhỏ trong docs có thể đi cùng PR khác.

## Nội dung issue

Nêu mục tiêu, phạm vi, điều kiện để coi issue là hoàn thành và ghi chú kiểm thử nếu phù hợp. Dùng mẫu tương ứng trong [thư mục mẫu issue](../../.github/ISSUE_TEMPLATE/).

## Nhãn và trường trên board

- Dùng label để biết issue thuộc mảng nào hoặc ảnh hưởng đến môi trường nào. Các label hiện có gồm `backend`, `frontend`, `database`, `devops`, `docs`, `security`, `staging` và `production`.
- Board có các trường Status, Priority, Component, Estimate, Start date và Target date.
- Mỗi milestone tương ứng với một sprint, từ Sprint 0 đến Sprint 5.
- Thêm mọi issue vào board và điền Component cùng Type.

| Priority | Ý nghĩa |
| --- | --- |
| `P0` | Chặn deploy hoặc làm gián đoạn một luồng chính |
| `P1` | Quan trọng, cần làm ngay |
| `P2` | Có thể làm sau, các việc khác vẫn tiếp tục được |
| `P3` | Đưa vào backlog |

| Status | Ý nghĩa |
| --- | --- |
| `Backlog` | Chưa lên kế hoạch |
| `Todo` | Đã đưa vào sprint, chưa ai làm |
| `In Progress` | Đã có người nhận và đang làm |
| `In Review` | Đã mở PR, đang review và kiểm thử |
| `Done` | PR đã merge |
| `Blocked` | Đang chờ công việc khác |

## Nhận việc

Thành viên backend và frontend tự chọn issue trên board, gán issue cho mình rồi chuyển Status sang `In Progress`.
