// ==============================================================================
// KEEP A CHANGELOG (1.1.0) SPECIFICATION FOR SCHOOL ADMIN SYSTEM
// Guiding principles:
// 1. Changelogs are for humans, not machines.
// 2. An entry for every single version.
// 3. Grouped categories: Added, Changed, Fixed, Security, Deprecated, Removed.
// 4. Chronological order (latest first) with release dates.
// 5. Weekly Release Cadence: 1 single consolidated release per calendar week (Mon–Sun).
// ==============================================================================

export const SYSTEM_RELEASES = [
  {
    "version": "0.6.7",
    "date": "2026-12-18",
    "isLatest": true,
    "summary": {
      "id": "Penambahan dukungan bilingual (English + Indonesia) pada modul Agility Check (migrasi kolom *_en, API fallback aman, antarmuka admin /data/agility-check, dan form publik cPanel), penyelarasan urutan mata pelajaran rapor MYP agar konsisten mengikuti master /data/subject, perbaikan error ekspor ZIP rapor MYP per kelas (generateClassReportZIP) dan batching Semester 1, penambahan fitur override manual Nilai Akhir Semester Subject Strand di /data/pyp beserta sinkronisasinya ke PDF & HTML Preview, serta fitur Preset Jadwal Pelajaran (Save / Load per tahun ajaran) di /data/timetable.",
      "en": "Added bilingual English + Indonesian support to the Agility Check module (*_en schema columns, safe API fallbacks, /data/agility-check admin UI, and cpanel-agility-check public forms), aligned MYP report subject ordering with the /data/subject master list, fixed the MYP class ZIP report crash (generateClassReportZIP) with Semester 1 batching, added manual override support for Semester Final Subject Strand Ratings in /data/pyp synced across IB PYP & Conversion PDFs and HTML Previews, and added Year-Scoped Timetable Presets (Save / Load) in /data/timetable.",
      "zh": "为 Agility Check 敏捷性测试模块新增双语支持（英语 + 印尼语：*_en 数据列迁移、安全接口降级、/data/agility-check 管理界面及 cpanel-agility-check 公开表单）、将 MYP 成绩单学科排序与 /data/subject 主列表完全对齐、修复全班 MYP 成绩单 ZIP 导出崩溃并优化第 1 学期批量查询，在 /data/pyp 新增学科指标学期总评（Semester Final）手动覆盖功能并同步至 PDF 及 HTML 预览，同时在 /data/timetable 新增按学年范围的课表预设（保存/加载）功能。"
    },
    "sections": {
      "added": [
        {
          "id": "Menambahkan dukungan bilingual penuh (English + Indonesia) pada modul Agility Check: kolom terjemahan opsional question_text_en dan option_a_en–option_d_en pada tabel agility_questions beserta migrasi SQL terjemahan untuk 16 soal resmi (migrations/add-agility-check-bilingual.sql & add-agility-check-tables.sql), API /api/public/agility-check dan /api/data/agility-check/questions dengan fallback skema pre-migrasi yang aman via isMissingColumnError, input & badge status bahasa (EN + ID / EN Parsial / ID Only) pada /data/agility-check, serta tampilan pertanyaan, pilihan ganda A–D, biodata, petunjuk, dan halaman konfirmasi bilingual di portal Hostinger/cPanel (cpanel-agility-check/index.php & submit.php).",
          "en": "Added full bilingual (English + Indonesian) support to the Agility Check recruitment assessment module: nullable question_text_en and option_a_en–option_d_en columns on agility_questions with idempotent SQL translations for all 16 official questions (migrations/add-agility-check-bilingual.sql & add-agility-check-tables.sql), pre-migration-safe fallback queries in /api/public/agility-check and /api/data/agility-check/questions via isMissingColumnError, bilingual editor fields and language status badges (EN + ID / EN Parsial / ID Only) on /data/agility-check, and bilingual questions, options A–D, candidate fields, instructions, and submission confirmation screens on cpanel-agility-check/index.php & submit.php.",
          "zh": "为招聘评估模块 Agility Check 全面新增英印双语支持：在 agility_questions 表中新增可选英文列 question_text_en 与 option_a_en–option_d_en，附带 16 道官方题目的幂等双语迁移脚本（migrations/add-agility-check-bilingual.sql 与 add-agility-check-tables.sql）；在 /api/public/agility-check 与 /api/data/agility-check/questions 通过 isMissingColumnError 提供迁移前安全降级；在 /data/agility-check 新增英文翻译编辑框、语言状态徽章（EN + ID / EN Parsial / ID Only）及作答详情双语展示；并在 cpanel-agility-check/index.php 与 submit.php 同步呈献英印双语题干、A–D 选项、填报引导及提交回执页面。"
        },
        {
          "id": "Menambahkan pengiriman notifikasi Email & Google Chat otomatis kepada Wali Kelas 1 dan Wali Kelas 2 / Co-Teacher (kelas_user_id & kelas_user_id_2 sesuai tahun ajaran tanggal kejadian) pada modul Incident Report (/api/notifications/incident-report & incidentNotificationHelpers.js), baik saat laporan baru dibuat maupun saat ada pembaruan tindak lanjut (follow-up), terdeduplikasi otomatis dengan daftar penerima unit (incident_unit_recipients) dan pelapor, serta menambahkan catatan informasi di /settings/incident-report.",
          "en": "Added automatic Email & Google Chat notifications to both Homeroom Teachers (Wali Kelas 1 & 2 / kelas_user_id & kelas_user_id_2 matched to the incident date's academic year) in the Incident Report module (/api/notifications/incident-report & incidentNotificationHelpers.js) for both new incident reports and follow-up updates, cleanly deduplicated against incident_unit_recipients and the reporter, plus an informational notice on /settings/incident-report.",
          "zh": "在事件报告模块（/api/notifications/incident-report 与 incidentNotificationHelpers.js）新增自动向涉事学生所属学年班级的一号及二号班主任（Wali Kelas 1 & 2，对应 kelas_user_id 与 kelas_user_id_2）发送 Email 与 Google Chat 通知：同时覆盖新报告提交和跟进反馈更新（follow-up），并与学部接收名单（incident_unit_recipients）及报告人自动去重，并在 /settings/incident-report 页面新增提示说明。"
        },
        {
          "id": "Mengintegrasikan kalender libur karyawan (school_holidays & special_day_rules) dengan seluruh jadwal timetable dan modul akademik siswa melalui resolver terpusat src/lib/holidayResolver.js: hari libur Global (role_id = null), hari libur peran guru/akademik (MYP/PYP), dan aturan libur seluruh karyawan (special_day_rules dengan scope_type = 'all' & is_work_day = false) otomatis berlaku sebagai hari libur siswa pada Weekly Plan (warning tanggal di /data/topic-new), Weekly Calendar (WeeklyCalendarPlanner.jsx), Weekly Overview (/data/weekly-overview & Preview + DOCX /data/topic-new), Banner Libur Dashboard Guru (GlobalActionCards.jsx), serta Banner Libur & Acara Khusus di Dashboard Siswa (/dashboard/student), sedangkan aturan individu (scope_type = 'user') tetap diabaikan; sekaligus menambahkan kolom affects_students (migrations/add-school-holidays-affects-students.sql & DATABASE_SCHEMA.md), checkbox 'Berlaku juga untuk Siswa' + badge status di /data/attendance-settings, serta tampilan ringkas 'Synced from Staff Holidays & Special Days' di tab Academic Exceptions /data/timetable.",
          "en": "Integrated staff holiday calendars (school_holidays & special_day_rules) with student timetables and academic modules via a centralized read-time resolver (src/lib/holidayResolver.js): Global holidays (role_id = null), teaching/academic role holidays (scoped cleanly to MYP/PYP classes or all classes), and all-staff non-working special_day_rules (scope_type = 'all' & is_work_day = false) now automatically propagate as student holidays across Weekly Plan date warnings (/data/topic-new), Weekly Calendar (WeeklyCalendarPlanner.jsx), Weekly Overview (/data/weekly-overview & Preview + DOCX), Teacher Dashboard holiday banners (GlobalActionCards.jsx), and a new Holiday / Special Event banner on the Student Dashboard (/dashboard/student), while individual user rules (scope_type = 'user') remain staff-only; added the affects_students flag (migrations/add-school-holidays-affects-students.sql & DATABASE_SCHEMA.md), a smart-default 'Berlaku juga untuk Siswa' checkbox and status badges on /data/attendance-settings, and a read-only 'Synced from Staff Holidays & Special Days' view inside /data/timetable.",
          "zh": "通过统一读取解析器（src/lib/holidayResolver.js）实现员工节假日日历（school_holidays 与 special_day_rules）与学生课表及教学模块的实时联动：全局节假日（role_id = null）、教学/学术岗位假期（按 MYP/PYP 学段或全校自动匹配）以及面向全体员工的非工作日规则（special_day_rules 中 scope_type = 'all' 且 is_work_day = false）会自动同步至 Weekly Plan 日期提醒（/data/topic-new）、Weekly Calendar、Weekly Overview（含预览与 DOCX 导出）、教师仪表盘停课横幅（GlobalActionCards.jsx）及新增的学生仪表盘节假日/特别活动横幅（/dashboard/student），而针对单个员工的规则（scope_type = 'user'）不会影响学生；同时新增 affects_students 字段迁移（migrations/add-school-holidays-affects-students.sql 与 DATABASE_SCHEMA.md）、/data/attendance-settings 里的“同步至学生”复选框与状态徽章，以及 /data/timetable 中的只读同步假期列表。"
        },
        {
          "id": "Menambahkan sub-menu baru 'Weekly Calendar' ('Kalender Mingguan' / '每周日历', beserta kunci i18n topicNew.subMenu.weeklyCalendar di en/id/zh) di samping tab Weekly Plan pada /data/topic-new (src/app/data/topic-new/components/WeeklyCalendarPlanner.jsx & lib/weeklyCalendarHelpers.js): dirancang khusus agar guru langsung melihat jadwal mata pelajaran yang diajarnya sendiri lintas semua jenjang/grade (Senin–Jumat) tanpa filter kelas atau mapel tambahan (serta pemilih guru khusus Admin untuk supervisi), tersinkronisasi penuh dengan timetable, Weekly Rotation (timetable_week_assignment), hari libur (timetable_exception), serta menggabungkan jam pelajaran berurutan maupun yang terpotong jeda break/lunch hingga 45 menit menjadi 1 kartu ringkas (menampilkan nama pelajaran, kelas, jam, serta ikon edit di pojok kanan atas); guru cukup mengklik kartu tersebut dan hanya memilih Unit (tanpa perlu memilih nomor minggu manual) untuk mengisi atau menyunting Learning Goal, Activities, Resources, dan Reflection, karena sistem otomatis menyusun urutan minggu secara kronologis (reconcileTopicWeeklyPlans) dan memperpanjang topic_duration unit secara dinamis di Weekly Plan & Unit Planner, dilengkapi konfirmasi hapus aman serta tab per hari untuk tampilan mobile.",
          "en": "Added a new 'Weekly Calendar' sub-menu tab (with full en/id/zh translations for topicNew.subMenu.weeklyCalendar) alongside Weekly Plan on /data/topic-new (src/app/data/topic-new/components/WeeklyCalendarPlanner.jsx & lib/weeklyCalendarHelpers.js): focused purely on the logged-in teacher's own taught subjects across all grades (Mon–Fri) without distracting class/grade or subject filter dropdowns (plus an Admin-only teacher switcher), synced live with timetable, Weekly Rotation (timetable_week_assignment), school holidays (timetable_exception), and automatically merging consecutive teaching blocks—including same-class lessons split across break/lunch gaps up to 45 minutes—into a clean minimal card (subject name, grade label, time range, and top-right edit icon); teachers simply click a card and choose only the Unit (no manual Unit Week picker needed) to create, edit, or delete that session's Learning Goal, Activities, Resources, and Reflection, while reconcileTopicWeeklyPlans automatically assigns chronological week numbers per calendar week and dynamically updates topic_duration across Weekly Plan & Unit Planner, complete with safe delete confirmation and mobile day-by-day tabs.",
          "zh": "在 /data/topic-new 的 Weekly Plan 旁新增全新「Weekly Calendar / 每周日历」子菜单标签页（并在 en/id/zh 补充 topicNew.subMenu.weeklyCalendar 多语言翻译，详见 src/app/data/topic-new/components/WeeklyCalendarPlanner.jsx 与 lib/weeklyCalendarHelpers.js）：界面专为任课教师精简，跨所有年级仅展示当前教师本人所授学科的周一至周五周历（移除多余的年级/班级与学科筛选，仅对管理员保留教师切换下拉框），实时同步 timetable、Weekly Rotation 按周轮换预设及 timetable_exception 节假日，并将连续节次及被 45 分钟以内午休/课间分隔的同班同科连续课程自动合并为一张简洁卡片（仅展示学科名称、班级、时间段与右上角编辑图标）；教师点击卡片后只需选择 Unit（无需手动选择周次）即可录入、编辑或删除该课时的 Learning Goal、Activities、Resources 与 Reflection，后台通过 reconcileTopicWeeklyPlans 按自然周自动顺序排列周次并动态扩展 topic_duration 同步至 Weekly Plan 与 Unit Planner，同时配有安全删除确认和手机端按日切换标签。"
        },
        {
          "id": "Menambahkan kategori izin tidak masuk baru 'Certain Leave' (kode: certain_leave) pada master leave_types (migrations/add-certain-leave-type.sql) dengan aturan keterangan wajib diisi (requires_reason = true) dan unggah dokumen pendukung bersifat opsional (requires_upload = false dengan upload_label), serta menyelaraskan aturan dan labelnya di attendanceExcuseRules.js, /api/attendance/operational-leave, /data/attendance-approvals, /data/attendance-check, dan /data/attendance-report.",
          "en": "Added the new 'Certain Leave' absent excuse category (code: certain_leave) to leave_types (migrations/add-certain-leave-type.sql) enforcing a mandatory written explanation (requires_reason = true) with optional document upload (requires_upload = false with upload_label), and synced its rule and display labels across attendanceExcuseRules.js, /api/attendance/operational-leave, /data/attendance-approvals, /data/attendance-check, and /data/attendance-report.",
          "zh": "在 leave_types 主表中新增缺勤请假类别「Certain Leave」（代码：certain_leave，见 migrations/add-certain-leave-type.sql），设置必须填写说明（requires_reason = true）且证明文件上传为可选（requires_upload = false 并配置 upload_label），并在 attendanceExcuseRules.js、/api/attendance/operational-leave、/data/attendance-approvals、/data/attendance-check 与 /data/attendance-report 同步其校验规则与显示名称。"
        },
        {
          "id": "Menambahkan fitur penjadwalan Rotasi Preset Mingguan ('Weekly Rotation' pada /data/timetable via WeeklyRotationTab.jsx & tabel timetable_week_assignment pada migrations/add-timetable-week-assignment.sql & DATABASE_SCHEMA.md): admin dapat menetapkan preset jadwal tertentu per minggu (Senin–Jumat) lengkap dengan pembangun pola cepat (Single Preset maupun Repeating Pattern A → B → ...) dan daftar minggu per bulan; sekaligus menghubungkan resolver jadwal terpusat (src/lib/timetableResolver.js dengan paginasi fetchAllRows & kalkulasi tanggal lokal) ke Weekly Overview (/data/weekly-overview & /data/topic-new), saran tanggal & validasi Weekly Plan (/data/topic-new), Jadwal Mengajar Guru (GlobalActionCards.jsx), serta Jadwal Siswa (/dashboard/student termasuk perbaikan query teacher_user_id).",
          "en": "Added Weekly Preset Rotation scheduling ('Weekly Rotation' tab on /data/timetable via WeeklyRotationTab.jsx and timetable_week_assignment in migrations/add-timetable-week-assignment.sql & DATABASE_SCHEMA.md): admins can assign saved timetable presets to specific weeks (Mon–Fri) using either per-week dropdowns or the Quick Fill / Repeating Pattern builder (A → B → ...), and connected a unified week-aware resolver (src/lib/timetableResolver.js with fetchAllRows pagination & local date math) across Weekly Overview (/data/weekly-overview & /data/topic-new), Weekly Plan schedule suggestions & warnings (/data/topic-new), Teacher Teaching Schedule (GlobalActionCards.jsx), and Student Dashboard (/dashboard/student, also replacing the stale timetable_user_id query).",
          "zh": "在 /data/timetable 新增「Weekly Rotation」按周轮换课表预设功能（WeeklyRotationTab.jsx 及 migrations/add-timetable-week-assignment.sql 中的 timetable_week_assignment 表，已同步至 DATABASE_SCHEMA.md）：支持按月份查看各周并单独指定预设，或通过快速填充与交替循环生成器（如 A → B → ...）批量配置整段周次；同时通过统一周次解析器（src/lib/timetableResolver.js，采用 fetchAllRows 分页与本地日期计算）全面接入 Weekly Overview（/data/weekly-overview 与 /data/topic-new）、Weekly Plan 日期建议与冲突提醒（/data/topic-new）、教师授课日程卡（GlobalActionCards.jsx）及学生端仪表盘课表（/dashboard/student，并顺带修复旧字段 timetable_user_id 查询错误）。"
        },
        {
          "id": "Menambahkan fitur Preset Jadwal Pelajaran pada /data/timetable (src/app/data/timetable/page.jsx, TimetablePresetsModal.jsx, dan timetablePresetHelpers.js) yang didukung tabel baru timetable_preset (migrations/add-timetable-preset.sql & DATABASE_SCHEMA.md): admin dapat menyimpan (Save New), memuat ulang (Load dengan pratinjau validasi kelas/mapel & guard rollback otomatis), menimpa (Update), mengganti nama/catatan, serta menghapus preset jadwal untuk seluruh kelas sekaligus dalam tahun ajaran masing-masing tanpa memengaruhi Academic Exceptions; dilengkapi deteksi kecocokan fingerprint jadwal aktif/modified serta paginasi fetchAllRows (>1.000 baris) pada query timetable dan detail_kelas.",
          "en": "Added Year-Scoped Timetable Presets on /data/timetable (src/app/data/timetable/page.jsx, TimetablePresetsModal.jsx, and timetablePresetHelpers.js) backed by timetable_preset (migrations/add-timetable-preset.sql & DATABASE_SCHEMA.md): admins can save, load (with stale-mapping validation and automatic rollback protection), overwrite, rename, and delete full-year timetable snapshots across all classes at once within each academic year without touching Academic Exceptions, complete with live schedule fingerprint matching ('Active' / 'Modified') and chunked fetchAllRows (>1,000-row) queries for timetable and detail_kelas.",
          "zh": "在 /data/timetable 新增按学年范围的课表预设功能（src/app/data/timetable/page.jsx、TimetablePresetsModal.jsx 与 timetablePresetHelpers.js）及 timetable_preset 数据表（migrations/add-timetable-preset.sql 与 DATABASE_SCHEMA.md）：支持按学年一次性为全校班级保存（Save）、一键加载（带班级/学科有效性与自动回滚保护）、覆盖更新（Update）、重命名及删除课表快照，完全不影响 Academic Exceptions 临时调休设置，并提供实时课表指纹比对（Active / Modified）与基于 fetchAllRows 的千行以上分页读取。"
        },
        {
          "id": "Menambahkan dukungan edit/override manual pada mode Semester Final ('∑ Sem Final') di tab Subject /data/pyp (src/app/data/pyp/page.jsx) lengkap dengan lencana 'Manual', tampilan nilai otomatis pembanding, nama guru pengubah, tombol Reset per sel, serta Reset All Manual batch: didukung tabel baru pyp_strand_final_rating (migrations/add-pyp-strand-final-rating.sql & DATABASE_SCHEMA.md), helper resolveEffectiveStrandFinalRating di src/lib/utils.js, dan sinkronisasi penuh ke cetak PDF & modal HTML Preview Rapor IB PYP (pypPdfGenerator.js) maupun Rapor Conversion SD 70–100 (pypConversionPdfGenerator.js & PypReportPreviewModal.jsx).",
          "en": "Added editable manual override support for Semester Final Subject Strand Ratings ('∑ Sem Final' mode in /data/pyp Tab Subject, src/app/data/pyp/page.jsx) complete with 'Manual' badge, auto-average comparison, overriding teacher attribution, per-cell Reset, and batch Reset All Manual: backed by pyp_strand_final_rating (migrations/add-pyp-strand-final-rating.sql & DATABASE_SCHEMA.md), resolveEffectiveStrandFinalRating in src/lib/utils.js, and full sync to IB PYP Report PDF & HTML Preview (pypPdfGenerator.js) as well as SD 70–100 Conversion PDF & HTML Preview (pypConversionPdfGenerator.js & PypReportPreviewModal.jsx).",
          "zh": "在 /data/pyp 的 Subject 标签页「∑ Sem Final」模式中新增学期总评（Semester Final）手动调整与覆盖功能（src/app/data/pyp/page.jsx），支持显示「Manual」徽章、自动均值对照、修改教师姓名、单格重置及一键「Reset All Manual」批量还原；同步新增 pyp_strand_final_rating 表迁移脚本（migrations/add-pyp-strand-final-rating.sql 与 DATABASE_SCHEMA.md）、src/lib/utils.js 中的 resolveEffectiveStrandFinalRating 公共逻辑，并完整同步至 IB PYP 成绩单 PDF/HTML 预览（pypPdfGenerator.js）及 SD 70–100 换算成绩单 PDF/HTML 预览（pypConversionPdfGenerator.js 与 PypReportPreviewModal.jsx）。"
        }
      ],
      "changed": [
        {
          "id": "Menyesuaikan jadwal sesi akhir pekan (Weekend: Sabtu & Minggu) sewa lapangan pada master court_time_slots, API sewa lapangan, cpanel-sewa-lapangan/index.php, serta /data/court-rental dengan jeda pembersihan 1 jam menjadi: 06:00 - 08:00, 09:00 - 11:00, 11:00 - 13:00, 14:00 - 16:00 (Mahameru / Tidak Tersedia), 17:00 - 19:00, dan 20:00 - 22:00 (seluruhnya durasi 2 jam penuh), sedangkan Weekday tetap 18:00 - 20:00 dan 20:00 - 22:00.",
          "en": "Updated Weekend (Saturday & Sunday) court rental time slots across court_time_slots, the court rental APIs, cpanel-sewa-lapangan/index.php, and /data/court-rental to include 1-hour cleaning gaps: 06:00 - 08:00, 09:00 - 11:00, 11:00 - 13:00, 14:00 - 16:00 (Mahameru / Unavailable), 17:00 - 19:00, and 20:00 - 22:00 (all full 2-hour sessions), while Weekdays remain 18:00 - 20:00 and 20:00 - 22:00.",
          "zh": "更新了周末（周六及周日）场地租借时段配置（涵盖 court_time_slots、场地租赁 API、cpanel-sewa-lapangan/index.php 与 /data/court-rental），为保洁预留 1 小时缓冲：06:00 - 08:00、09:00 - 11:00、11:00 - 13:00、14:00 - 16:00（Mahameru 占用 / 不可用）、17:00 - 19:00 与 20:00 - 22:00（均为完整 2 小时场次），工作日保持 18:00 - 20:00 与 20:00 - 22:00。"
        },
        {
          "id": "Menghapus pilihan sesi jam sebelum pukul 18:00 (16:00 - 18:00) khusus hari kerja (Weekday Senin–Jumat) pada master court_time_slots, API sewa lapangan (src/app/api/public/court-rental/route.js & src/app/api/court-rental/slots/route.js), cpanel-sewa-lapangan/index.php, serta /data/court-rental, sehingga pada hari kerja hanya sesi mulai 18:00 ke atas yang ditampilkan (18:00 - 20:00 dan 20:00 - 22:00) sementara jadwal akhir pekan (Weekend) tetap mencakup 16:00 - 18:00.",
          "en": "Removed pre-18:00 weekday time slots (16:00 - 18:00 on Monday–Friday) from court_time_slots, the court rental APIs (src/app/api/public/court-rental/route.js & src/app/api/court-rental/slots/route.js), cpanel-sewa-lapangan/index.php, and /data/court-rental so weekdays strictly open starting at 18:00 WIB (18:00 - 20:00 & 20:00 - 22:00) while weekends keep 16:00 - 18:00.",
          "zh": "移除了工作日（周一至周五）18:00 之前（16:00 - 18:00）的场地租借时段（涉及 court_time_slots 主表、场地租赁 API src/app/api/public/court-rental/route.js 与 src/app/api/court-rental/slots/route.js、cpanel-sewa-lapangan/index.php 及后台 /data/court-rental），工作日现仅展示 18:00 起开放的时段（18:00 - 20:00 与 20:00 - 22:00），周末仍保留 16:00 - 18:00。"
        },
        {
          "id": "Menyederhanakan tampilan keterangan sesi jam rutin klub mitra (Mahameru) pada halaman publik sewa lapangan (cpanel-sewa-lapangan/index.php & src/app/api/public/court-rental/route.js) agar jam terblokir langsung dicoret dengan label singkat 'Tidak Tersedia' / 'Unavailable' / '不可用' tanpa menampilkan teks 'Jadwal Rutin: Mahameru Basketball Club', sambil mempertahankan detail kontrak internal di panel admin /data/court-rental.",
          "en": "Simplified the public court rental slot label for recurring partner club blocks (cpanel-sewa-lapangan/index.php & src/app/api/public/court-rental/route.js) so blocked slots render with a clean strikethrough and 'Tidak Tersedia' / 'Unavailable' / '不可用' instead of displaying 'Jadwal Rutin: Mahameru Basketball Club', while preserving contract details on the internal /data/court-rental dashboard.",
          "zh": "简化公共场地租赁页面的合作俱乐部固定时段提示（cpanel-sewa-lapangan/index.php 与 src/app/api/public/court-rental/route.js）：被占用的时段在划掉时间后直接显示「Tidak Tersedia / Unavailable / 不可用」，不再对外展示「Jadwal Rutin: Mahameru Basketball Club」字样，同时在后台 /data/court-rental 保留完整内部合同备注。"
        },
        {
          "id": "Merombak halaman jadwal piket /data/door_greeter dari tabel 16 kolom menjadi tampilan Kalender Bulanan Senin–Jumat yang dapat diklik (DutyCalendarGrid.jsx, DutyDayModal.jsx, dutyHelpers.js, StaffPickerCell.jsx, DutySummaryModal.jsx, dan DutyPrintSheet.jsx): klik tanggal mana saja untuk membuka modal edit harian dengan bagian Morning Devotion & Prayer selalu terbuka serta bagian Door Greeter, Break Duty, dan Lunch Duty yang dapat dilipat (collapsible, otomatis terbuka untuk MYP atau jika sudah terisi dan terlipat jika kosong di unit PYP/DP/Operational), mengunci tanggal hari libur sesuai unit masing-masing (unit sekolah mengikuti libur sekolah, sedangkan Operational mengikuti kalender libur Operational), menambahkan navigasi Prev/Next Day di dalam modal, Copy Week batch upsert langsung ke minggu tujuan, ringkasan beban piket (Summary), pencarian staf berbasis highlight kalender, tampilan kartu mingguan mobile, dan lembar cetak A4 lanskap khusus.",
          "en": "Redesigned /data/door_greeter from the 16-column spreadsheet table into a clickable Mon–Fri Monthly Calendar (DutyCalendarGrid.jsx, DutyDayModal.jsx, dutyHelpers.js, StaffPickerCell.jsx, DutySummaryModal.jsx, and DutyPrintSheet.jsx): clicking any workday opens a day editor modal with Morning Devotion & Prayer expanded and collapsible sections for Morning Door Greeter, Break Duty, and Lunch Duty (auto-expanded for MYP or pre-filled dates and collapsed when empty for PYP/DP/Operational), locks dates against per-unit holidays (school units follow school holidays while Operational follows Operational unit holidays via fetchUnitHolidayMap), supports Prev/Next Day modal stepping, direct batch-upsert Copy Week, searchable StaffPickerCell dropdowns, conflict detection, a Workload Summary modal, mobile weekly cards, and an A4 landscape print view.",
          "zh": "将 /data/door_greeter 从 16 列宽表格重构为可点击的周一至周五月历视图（DutyCalendarGrid.jsx、DutyDayModal.jsx、dutyHelpers.js、StaffPickerCell.jsx、DutySummaryModal.jsx 与 DutyPrintSheet.jsx）：点击任意工作日即可打开单日编辑弹窗，其中晨祷（Morning Devotion）常驻展开，迎宾（Door Greeter）、课间值日（Break）和午休值日（Lunch）支持折叠（MYP 或已有排班时默认展开，PYP/DP/Operational 为空时默认折叠）；按各学部同步节假日锁定（学校学部同步学校假期，Operational 遵循行政后勤部假期），支持弹窗内上一天/下一天切换、直接批量写入的 Copy Week、支持搜索的 StaffPickerCell 下拉、冲突检测、工作量统计弹窗、移动端周卡片及 A4 横向打印视图。"
        },
        {
          "id": "Mengunci pengisian rencana pelajaran pada hari libur baik di Weekly Plan maupun Weekly Calendar (/data/topic-new): mengganti input tanggal DATE OF USE di Weekly Plan dengan kalender kustom HolidayAwareDatePicker.jsx yang mewarnai tanggal libur menjadi merah dengan tooltip nama libur serta menonaktifkan kliknya, menandai tanggal kelas terjadwal dengan titik hijau, dan memblokir simpan apabila ada sesi bertanggal libur; serta mengunci kartu pelajaran pada hari libur di Weekly CalendarPlanner.jsx (ikon gembok/ban, nonaktifkan klik baru dan simpan, tetap mengizinkan hapus jika ada data lama).",
          "en": "Locked lesson plan entry on school holidays across both Weekly Plan and Weekly Calendar (/data/topic-new): replaced the browser date input in Weekly Plan with a custom HolidayAwareDatePicker popover (HolidayAwareDatePicker.jsx) that highlights school holidays in red with hover labels and disables selection, marks scheduled class days with an emerald dot, and blocks saving sessions dated on a holiday; also locked holiday lesson cards in WeeklyCalendarPlanner.jsx (ban icon, disabled card click and save guard while still allowing cleanup of any legacy saved entry).",
          "zh": "在 Weekly Plan 与 Weekly Calendar（/data/topic-new）中全面锁定节假日课时录入：将 Weekly Plan 的 DATE OF USE 替换为自定义日历组件 HolidayAwareDatePicker.jsx，以红色高亮并禁用点击节假日（悬停显示假期名称）、以绿点标注正常排课日并在保存时拦截节假日日期；同时在 WeeklyCalendarPlanner.jsx 中锁定节假日课程卡片（显示禁用图标并禁止新建或保存，若存在历史旧记录仍可点击清理）。"
        },
        {
          "id": "Meningkatkan pengalaman antarmuka pengisian Weekly Plan & pratinjau Weekly Overview di /data/topic-new (src/app/data/topic-new/page.jsx & UnitPlannerDocumentEditor.jsx): menjadikan field Unit duration (topic_duration) read-only dan otomatis tersinkronisasi dari jumlah minggu di Weekly Plan & Weekly Calendar (tanpa perlu diisi manual saat membuat Unit), menambahkan tombol '+' pada bar Week Stepper di Weekly Plan untuk menambah minggu baru secara instan serta ikon tutup '×' bergaya tab browser di samping tiap pill Week N untuk menghapus minggu tertentu lengkap dengan modal konfirmasi hapus dan penomoran ulang minggu otomatis (auto-renumber Week N+1 → Week N, pembersihan baris sisa DB, dan sinkronisasi topic_duration) agar cetakan PDF Unit Planner tidak pernah melompati nomor minggu, menghapus tombol & modal Delete All yang redundan serta merapikan badge berlebihan di header unit dan kartu minggu, menghapus tombol serta modal AI Assistant pada Weekly Plan agar lebih ringkas, otomatis memilih unit yang terakhir dibuka pengguna saat pertama kali masuk ke sub-menu Weekly Plan (tersimpan per pengguna di localStorage dengan fallback ke unit yang paling baru diperbarui di topic_weekly_plan dan menyelaraskan filter Tahun Ajaran, Kelas, dan Mata Pelajaran) serta otomatis mengarahkan tab minggu aktif ke minggu terakhir yang sudah terisi (atau Week 1 jika masih kosong semua), menambahkan Week Pill Stepper ringkas dengan tombol Previous/Next Week tepat di sisi kiri dan kanan daftar minggu beserta indikator status kesiapan (Ready / Needs Date or Goal / Empty) serta mode fokus 1 minggu atau tampil semua, menghapus banner Routine Timetable Schedule yang terpisah dan merapikan pilihan tanggal DATE OF USE dengan date picker kalender bersih yang langsung menampilkan peringatan apabila tanggal di luar jadwal (off-schedule) maupun bertepatan dengan hari libur (timetable_exception) sesuai timetable aktif & Weekly Rotation, menyederhanakan tampilan form dengan menghapus badge tujuan field yang mengganggu, memindahkan tombol Save Weekly Plan ke bar Unit Info di bagian atas agar mudah dijangkau tanpa sticky bar bawah, menambah konfirmasi saat menghapus sesi yang sudah berisi data, mengoptimalkan tata letak mobile (<640px), serta menampilkan info preset jadwal aktif dan jumlah pelajaran terisi (slot coverage) di header Preview Weekly Overview.",
          "en": "Improved the Weekly Plan, Unit Planner, and Weekly Overview UX on /data/topic-new (src/app/data/topic-new/page.jsx & UnitPlannerDocumentEditor.jsx): made Unit duration (topic_duration) read-only and automatically synced from the weeks managed in Weekly Plan & Weekly Calendar (no manual duration entry needed when creating units), added a '+' Add Week button directly on the Weekly Plan Week Pill Stepper along with a browser-tab-style '×' close button beside each Week N pill to delete individual weeks with a confirmation modal, automatic sequential week renumbering (Week N+1 → Week N), trailing DB row cleanup, and topic_duration sync so printed Unit Planner PDFs never skip week numbers, removed the redundant Delete All button/modal and decluttered excess pill badges from unit & week headers, removed the Weekly Plan AI Assistant button and modals to keep the editor focused, automatically restores and loads the user's last opened unit upon first opening the Weekly Plan sub-menu (persisted per user in localStorage with fallback to the most recently updated topic_weekly_plan and synced Year/Class/Subject cascade filters) and lands on the highest filled week number (falling back to Week 1 when empty); added a compact Week Pill Stepper with inline Previous/Next Week buttons, per-week readiness indicators, and Focus-1-Week vs Show-All toggle; removed the redundant Routine Timetable Schedule banner and quick-pick chips in favor of a clean DATE OF USE calendar date picker with live off-schedule and school-holiday (timetable_exception) warnings synced to the active timetable and Weekly Rotation; cleaned up distracting per-field destination badges, moved Save Weekly Plan into the top Unit Info bar, added confirmation before removing non-empty sessions; optimized mobile (<640px) responsiveness; and displayed active timetable preset + lesson coverage counts inside the Weekly Overview Preview modal.",
          "zh": "全面优化 /data/topic-new 中的 Unit Planner、Weekly Plan 编辑体验与 Weekly Overview 预览弹窗（src/app/data/topic-new/page.jsx 与 UnitPlannerDocumentEditor.jsx）：将 Unit Planner 中的单元周数（topic_duration）改为自动同步的只读显示（新建单元无需手动填写，统一由 Weekly Plan 与 Weekly Calendar 维护）；在 Weekly Plan 的周次切换条上新增「+」加周按钮，并在每个 Week N 标签旁新增浏览器标签风格的「×」关闭按钮用于删除单周（带二次确认弹窗），删除后自动将后续周次顺序重排（Week N+1 → Week N）、清理数据库残留行并同步更新单元周数（topic_duration），确保打印 Unit Planner PDF 时不会跳周；同时移除冗余的 Delete All 按钮与弹窗并精简单元及周卡片标题栏上多余的徽章；移除 Weekly Plan 中冗余的 AI Assistant 按钮与弹窗；首次打开 Weekly Plan 子菜单时自动加载用户上次打开的单元并定位到最后一个已填写周次；新增集成左右翻页按钮与就绪指示灯的紧凑型周次切换条；精简冗余的日程横幅并采用简洁的 DATE OF USE 日历日期选择器，配合基于活跃课表（遵循每周轮换预设）与 timetable_exception 节假日的实时非排课/节假日提醒；将 Save Weekly Plan 移至顶部信息栏；优化手机端（<640px）响应式排版；并在 Weekly Overview 预览弹窗顶部展示当前课表预设及课时统计。"
        },
        {
          "id": "Mewajibkan kelengkapan keempat kriteria (A, B, C, dan D) untuk menghitung nilai akhir (Progress Overview IB 1–7 serta konversi DIKNAS & Final Grade pada Progression Semester 2) pada mata pelajaran Core di rapor MYP (src/lib/mypMergedSubjects.js dan src/app/data/topic-new/lib/pdfGenerators.js): jika salah satu kriteria Core Subject masih kosong, nilai akhir ditampilkan sebagai '-' (strip) dan kolom konversi DIKNAS dikosongkan di Preview HTML, PDF satuan, maupun ekspor ZIP kelas, sedangkan mata pelajaran Non-Core dan Community Project tetap berjalan normal.",
          "en": "Required all four criteria (A, B, C, and D) to be populated before computing the final grade (IB 1–7 Progress Overview as well as Semester 2 Progression DIKNAS & Final conversion scores) for Core Subjects on MYP reports (src/lib/mypMergedSubjects.js and src/app/data/topic-new/lib/pdfGenerators.js): if any Core criterion is empty, the final Progress Overview renders as '-' and DIKNAS conversion is left blank across HTML Preview, single PDF, and class ZIP PDFs, while Non-Core subjects and Community Project remain unchanged.",
          "zh": "在 MYP 成绩单（src/lib/mypMergedSubjects.js 与 src/app/data/topic-new/lib/pdfGenerators.js）中要求核心学科（Core Subject）必须完整录入 A、B、C、D 全部四项评估标准后才计算学期总评（IB 1–7 Progress Overview）及第 2 学期 DIKNAS 换算与学年总分：只要有任意一项标准为空，总评在 HTML 预览、单人 PDF 与全班 ZIP PDF 中均显示「-」且留空 DIKNAS 换算成绩，非核心学科（Non-Core）与 Community Project 维持原有规则不变。"
        },
        {
          "id": "Menyeragamkan tampilan loader di seluruh rute /dashboard (/dashboard, /dashboard/teacher, /dashboard/purchasing, dan /dashboard/student) menggunakan komponen horizontal ProgressLoader berbasis persentase (src/components/ui/ProgressLoader.jsx) dengan label tahap berbahasa Inggris, dukungan tema Light/Dark, serta progres 0–100%, sekaligus mempercepat redirect /dashboard/page.jsx lewat cache rute sessionStorage dan query join tunggal agar transisi terasa mulus tanpa berganti bentuk spinner.",
          "en": "Unified loading indicators across /dashboard and all role dashboards (/dashboard/teacher, /dashboard/purchasing, /dashboard/student) with a reusable Light/Dark-aware horizontal percentage ProgressLoader (src/components/ui/ProgressLoader.jsx) displaying English milestone stages (0–100%), and optimized /dashboard/page.jsx redirection using sessionStorage route caching and a single joined query.",
          "zh": "将 /dashboard 及其各角色仪表盘页面（/dashboard/teacher、/dashboard/purchasing、/dashboard/student）的加载样式统一为自适应浅/深色主题的横向百分比进度条组件 ProgressLoader（src/components/ui/ProgressLoader.jsx），采用英文阶段提示并实时显示 0–100% 进度，同时通过 sessionStorage 路由缓存与单次联合查询优化 /dashboard/page.jsx 重定向体验，消除两种旋转图标交替闪烁的问题。"
        },
        {
          "id": "Memperbesar ukuran kotak input komentar Homeroom Comment di /data/pyp (src/app/data/pyp/page.jsx) dari 3 baris menjadi 8 baris (minHeight 190px hingga maxHeight 560px dengan fieldSizing: 'content') agar guru wali kelas dapat membaca dan menyunting seluruh paragraf komentar rapor siswa dengan leluasa.",
          "en": "Enlarged the Homeroom Comment textarea on /data/pyp (src/app/data/pyp/page.jsx) from 3 rows to 8 rows (minHeight 190px up to maxHeight 560px with fieldSizing: 'content') so homeroom teachers can comfortably read and edit full report card paragraphs.",
          "zh": "将 /data/pyp 中班主任评语（Homeroom Comment）文本框由 3 行扩展为 8 行（最小高度 190px、最大高度 560px 并启用 fieldSizing: 'content'，见 src/app/data/pyp/page.jsx），便于班主任直观完整地阅读和编辑整段成绩单评语。"
        }
      ],
      "fixed": [
        {
          "id": "Memperbaiki sejumlah bug pada /data/door_greeter dan API pengingat Google Chat /api/duty/notify (src/app/data/door_greeter/page.jsx, src/app/api/duty/notify/route.js, dan src/lib/holidayResolver.js): memilih tahun ajaran aktif secara otomatis berdasarkan tanggal lokal alih-alih tahun ajaran masa depan, menyaring dropdown khusus staf aktif non-siswa dengan paginasi fetchAllRows (>1.000 baris), menjaga unit_id saat menyimpan perubahan secara batch upsert dan menambahkan konfirmasi perubahan belum tersimpan (unsaved changes guard), memperbaiki pencarian agar turut mencari nama guru piket, mengekspor CSV sesuai unit yang aktif dengan escaping kutip yang benar, menghindari error duplikat lintas bulan pada Generate Dates sekaligus melewati hari libur unit (fetchUnitHolidayMap / buildUnitHolidayMap), menyelaraskan jam header tabel dengan duty_settings per unit, serta mencegah pengiriman notifikasi Google Chat saat hari libur/cuti staf dan menghentikan pencatatan log duplikat saat menjalankan endpoint mode uji (?test=true / ?test_email).",
          "en": "Fixed multiple bugs on /data/door_greeter and the Google Chat duty reminder API /api/duty/notify (src/app/data/door_greeter/page.jsx, src/app/api/duty/notify/route.js, and src/lib/holidayResolver.js): auto-selected the active academic year by local date instead of future years, restricted staff pickers to active non-student staff with fetchAllRows pagination (>1,000 rows), preserved row unit_id across batch upsert saves with an unsaved-changes navigation guard, updated search to match all 11 assigned staff slots, scoped CSV export to the active unit with proper quote escaping, checked database duplicates across months and unit holidays during Generate Dates, rendered dynamic unit duty_settings hours in table headers, skipped Google Chat duty notifications on unit/staff holidays, and prevented test-mode runs (?test=true / ?test_email) from writing into attendance_notification_log.",
          "zh": "修复 /data/door_greeter 与 Google Chat 值日提醒接口 /api/duty/notify 中的多项问题（src/app/data/door_greeter/page.jsx、src/app/api/duty/notify/route.js 与 src/lib/holidayResolver.js）：按本地日期自动选中当前学年而非未来学年，使用 fetchAllRows 分页加载并过滤掉学生与离职人员，在批量 upsert 保存时保留各行原本的 unit_id 并为切换学部/学年/月份加入未保存更改提醒，使搜索框支持按 11 个岗位的执勤人员姓名检索，将 CSV 导出限定为当前筛选学部并修复引号转义，让 Generate Dates 支持跨月查重并自动跳过学部节假日（fetchUnitHolidayMap / buildUnitHolidayMap），在表头动态显示各学部 duty_settings 时段，同时确保通知接口在学部节假日或个人休假日自动跳过提醒，且测试模式（?test=true / ?test_email）不再向 attendance_notification_log 写入记录以免影响正式推送。"
        },
        {
          "id": "Memperbaiki kegagalan simpan Weekly Plan ('Failed to save weekly plans' akibat Postgres 23502 null value in column 'id' / PostgREST PGRST102 ketika baris yang sudah memiliki id tercampur dengan minggu baru tanpa id pada batch upsert) di saveWeeklyPlans (src/app/data/topic-new/page.jsx) serta packWeeklyPlanSessions di Weekly Calendar (weeklyCalendarHelpers.js) dengan menghilangkan key id dari payload upsert berkonflik (topic_id, week_number); sekaligus memperbaiki jebakan modal 'Unsaved Weekly Plan Changes' saat berpindah tab (Save & Proceed kini memeriksa keberhasilan simpan, Discard Changes benar-benar memulihkan snapshot data awal, guard dibatasi hanya saat aktif di tab Weekly Plan, dan dirty checker ditahan selama proses loading unit), menghapus kode berbahaya yang sempat mereset topic_duration menjadi null saat ganti pilihan atau error muat, menampilkan detail pesan error Supabase yang sebenarnya, memperketat pengecekan error di WeeklyCalendarPlanner.jsx, serta memperbaiki indeks tab saat menghapus sesi.",
          "en": "Fixed 'Failed to save weekly plans' (caused by Postgres 23502 null value in column 'id' / PostgREST PGRST102 when mixing existing rows with newly added weeks in a batch upsert) in both saveWeeklyPlans (src/app/data/topic-new/page.jsx) and packWeeklyPlanSessions (weeklyCalendarHelpers.js) by omitting the id key from (topic_id, week_number) conflict upserts; fixed the stuck 'Unsaved Weekly Plan Changes' modal across tabs (Save & Proceed now checks the boolean save result, Discard Changes truly reverts to the initial snapshot, the guard is scoped to the active Weekly Plan sub-menu, and dirty comparison pauses while loading); removed stray topic_duration = null resets during unit deselection or load errors; surfaced detailed Supabase error messages; added missing error checks in WeeklyCalendarPlanner.jsx; and fixed the post-removal session tab index off-by-one.",
          "zh": "修复 Weekly Plan 保存报错「Failed to save weekly plans」（在 saveWeeklyPlans 与 Weekly Calendar 的 packWeeklyPlanSessions 批量 upsert 时，由于既有周次含 id 而新增周次不含 id 引发 Postgres 23502 id 非空约束 / PostgREST PGRST102 错误，现统一在按 (topic_id, week_number) 冲突更新时省略 id 字段）；同步修复切换标签页时反复弹出「Unsaved Weekly Plan Changes」的连环 Bug（Save & Proceed 校验保存返回值、Discard Changes 真正还原至初始数据快照、仅在处于 Weekly Plan 子菜单时拦截导航且加载期间暂停变更检测）；移除切换单元或加载异常时误将 topic_duration 重置为 null 的残留逻辑；展示实际错误详情并修复删除课时后的标签索引偏移。"
        },
        {
          "id": "Memperbaiki pilihan tanggal DATE OF USE pada Weekly Plan di /data/topic-new (src/app/data/topic-new/page.jsx) yang keliru menampilkan tanggal tahun ajaran 2022/2023 alih-alih tahun ajaran aktif kelas (misal 2026/2027) karena sebelumnya memprioritaskan field topic_year (yang menyimpan MYP Year 1–5) sebagai year_id sebelum kelas_year_id.",
          "en": "Fixed the Weekly Plan DATE OF USE scheduled-date dropdown on /data/topic-new (src/app/data/topic-new/page.jsx) showing wrong academic year dates (e.g., 2022/2023 instead of 2026/2027) caused by reading topic.topic_year (IB MYP Year 1–5) ahead of the class's kelas.kelas_year_id when resolving the Academic Year ID.",
          "zh": "修复 /data/topic-new 的 Weekly Plan 中 DATE OF USE 日期下拉选项误显示 2022/2023 学年而非班级所属学年（如 2026/2027）的问题：此前错误地优先将存储 IB MYP 年级（1–5）的 topic.topic_year 当作 year_id 读取，现改为直接从班级的 kelas.kelas_year_id 解析正确学年。"
        },
        {
          "id": "Memperbaiki tampilan guru yang muncul sebagai 'No teacher assigned' di /data/timetable (src/app/data/timetable/page.jsx) dengan menambahkan pengambilan subject.subject_user_id dan fallback ke guru default mata pelajaran apabila detail_kelas.teacher_user_id belum diisi secara khusus.",
          "en": "Fixed missing teacher labels ('No teacher assigned') on /data/timetable (src/app/data/timetable/page.jsx) by fetching subject.subject_user_id and falling back to the subject's default teacher whenever detail_kelas.teacher_user_id is not explicitly overridden.",
          "zh": "修复 /data/timetable（src/app/data/timetable/page.jsx）中课程卡片误显示为「No teacher assigned」的问题：补充查询 subject.subject_user_id 并在 detail_kelas.teacher_user_id 未单独覆盖时自动回退显示学科默认授课教师。"
        },
        {
          "id": "Menyelaraskan urutan pencetakan mata pelajaran pada rapor MYP (Preview HTML, PDF satuan, ZIP kelas, dan tabel Progression Semester 2) agar mengikuti urutan master /data/subject melalui helper compareMypReportRows di src/lib/mypMergedSubjects.js (kelompok Core terlebih dahulu lalu Non-Core, masing-masing diurutkan berdasarkan print_order ASC diikuti tie-breaker subject_id ASC), serta mengubah lookup ikon tabel ringkasan di buildStudentReportPDF (src/app/data/topic-new/lib/pdfGenerators.js) ke iconBySubjectId[row.subject_id] agar ikon tetap tepat meski urutan dikelompokkan ulang.",
          "en": "Aligned MYP report card subject ordering (HTML Preview, single PDF, class ZIP PDF, and Semester 2 Progression) with the /data/subject master order via compareMypReportRows in src/lib/mypMergedSubjects.js (Core before Non-Core, ordered by print_order ASC then subject_id ASC), and updated Summary Table icon lookups in buildStudentReportPDF (src/app/data/topic-new/lib/pdfGenerators.js) to use iconBySubjectId[row.subject_id] so icons stay matched after row grouping.",
          "zh": "通过 src/lib/mypMergedSubjects.js 中的 compareMypReportRows 将 MYP 成绩单各处学科排序（HTML 预览、单人 PDF、全班 ZIP PDF 及第 2 学期升学对比表）统一对齐至 /data/subject 主列表顺序（Core 学科优先于 Non-Core，组内按 print_order 升序并以 subject_id 升序作为同序次级规则），并将 buildStudentReportPDF（src/app/data/topic-new/lib/pdfGenerators.js）汇总表图标读取改为 iconBySubjectId[row.subject_id]，彻底避免分组重排后图标错位。"
        },
        {
          "id": "Memperbaiki crash 'unitName is not defined' saat mengunduh seluruh rapor MYP dalam 1 ZIP (generateClassReportZIP di src/app/data/topic-new/lib/pdfGenerators.js), mem-batch pengambilan assessment dan nilai Semester 1 menggunakan fetchAllRows pada Phase 1 agar halaman Progression Semester 2 tidak melakukan query berulang (N+1), serta menambahkan guard ID detail_kelas kosong dan deduplikasi nama file PDF di dalam arsip ZIP.",
          "en": "Fixed the 'unitName is not defined' ReferenceError during MYP class ZIP report downloads (generateClassReportZIP in src/app/data/topic-new/lib/pdfGenerators.js), batched Semester 1 assessment and grade fetches in Phase 1 using chunked fetchAllRows to eliminate N+1 queries on Semester 2 ZIP exports, and added empty detail_kelas guards plus ZIP filename deduplication.",
          "zh": "修复全班 MYP 成绩单打包 ZIP 下载时触发「unitName is not defined」崩溃的问题（src/app/data/topic-new/lib/pdfGenerators.js 中的 generateClassReportZIP），在第 1 阶段采用分片 fetchAllRows 批量预加载第 1 学期评估与成绩数据以消除第 2 学期 ZIP 导出的 N+1 循环查询，并补充空 detail_kelas 防护及 ZIP 压缩包内重名文件自动去重。"
        },
        {
          "id": "Memperbaiki tata letak tanda tangan pada Rapor Conversion SD PYP (pypConversionPdfGenerator.js & PypReportPreviewModal.jsx): tetap menjaga format 3 kolom dengan menampilkan hanya wali kelas pertama (baik nama maupun tanda tangannya), membatasi nama penanda tangan menjadi maksimal 3 kata (formatSignatureName), serta menyelaraskan baseline nama terhadap label jabatan agar tidak menumpuk di atas tulisan 'Homeroom Teacher'.",
          "en": "Fixed the signature layout on the PYP SD Conversion Report (pypConversionPdfGenerator.js & PypReportPreviewModal.jsx): keeps the 3-column layout showing only the first/primary homeroom teacher (name and signature), shortens signer names longer than 3 words to 3 words via formatSignatureName, and bottom-aligns name baselines cleanly above role labels so names never overlap 'Homeroom Teacher'.",
          "zh": "优化 PYP 小学部换算成绩单（pypConversionPdfGenerator.js 与 PypReportPreviewModal.jsx）的签名栏排版：保持 3 列布局并仅展示第一位主班主任的姓名与签名图，通过 formatSignatureName 将超过 3 个词的姓名精简为最多 3 个词，并动态按底对齐角色标题以避免文字重叠。"
        },
        {
          "id": "Memperbaiki error 'reportFilters is not defined' di tengah proses generate ZIP rapor MYP (buildStudentReportPDF di src/app/data/topic-new/lib/pdfGenerators.js mengganti referensi reportFilters?.semester menjadi parameter semester), menyelaraskan report_type data Health Report siswa MYP yang keliru, serta mengoptimasi ukuran file PDF & ZIP rapor MYP secara drastis melalui compress: true pada jsPDF, downscale & caching gambar beresolusi besar via canvas (loadOptimizedPdfImage untuk logo, ikon mapel, tanda tangan, dan cap), deduplikasi objek gambar dengan alias + 'FAST' pada seluruh addImage, serta kompresi DEFLATE pada JSZip.",
          "en": "Fixed the mid-batch 'reportFilters is not defined' ReferenceError during MYP class ZIP report downloads (replaced reportFilters?.semester with semester inside buildStudentReportPDF in src/app/data/topic-new/lib/pdfGenerators.js) and corrected an inconsistent PYP report_type row for a Grade 9 student, while dramatically reducing MYP PDF & ZIP file sizes via jsPDF compress: true, cached offscreen-canvas image downscaling (loadOptimizedPdfImage for logos, subject icons, signatures, and stamps), addImage alias + 'FAST' deduplication, and JSZip DEFLATE compression.",
          "zh": "修复全班 MYP 成绩单打包 ZIP 过程中途报「reportFilters is not defined」崩溃的问题（将 src/app/data/topic-new/lib/pdfGenerators.js 中 buildStudentReportPDF 内的 reportFilters?.semester 修正为 semester 参数）并修正 9 年级一名学生体检表的错误 report_type，同时通过启用 jsPDF compress: true、离线画布图片缩放缓存（loadOptimizedPdfImage 统一压缩校徽、学科图标、签名与公章）、addImage alias + 'FAST' 复用去重以及 JSZip DEFLATE 压缩大幅减小导出的 PDF 与 ZIP 文件体积。"
        }
      ]
    }
  },
  {
    "version": "0.6.6",
    "date": "2026-12-11",
    "isLatest": false,
    "summary": {
      "id": "Penyelarasan tampilan halaman /data/attendance-check dan /sales/uniform ke desain Minimalist UI (warm monochrome, pastel lembut, dan dukungan penuh tema Light/Dark) disertai perbaikan integritas stok, timezone WIB, paginasi Supabase >1.000 baris, optimasi modul penjualan seragam, perbaikan menyeluruh di modul PO, stok awal, audit supplier, master data seragam/supplier/user, dokumentasi skema, perbaikan override guru per kelas pada /data/topic-new, serta penambahan fitur Rekap Kelengkapan Nilai & Rapor PYP (/data/pyp).",
      "en": "Aligned /data/attendance-check and /sales/uniform to the Minimalist UI design system (warm monochrome palette, muted pastels, and full Light/Dark mode) alongside uniform sales fixes, comprehensive PO/initial-stock/audit/master-data fixes, MYP per-class teacher override fixes in /data/topic-new, and a new PYP Grade & Report Completeness Recap tab in /data/pyp.",
      "zh": "将 /data/attendance-check 与 /sales/uniform 页面统一调整为支持浅/深色主题的 Minimalist UI 极简暖调单色设计，全面修复校服进销存及基础资料缺陷与 /data/topic-new 分班代课教师覆盖逻辑，并在 /data/pyp 新增成绩与评语完整度汇总功能。"
    },
    "sections": {
      "added": [
        {
          "id": "Menambahkan tab baru 'Grade Recap' (PypCompletenessRecap.jsx) berbahasa Inggris beserta ekspor multi-sheet Excel (pypCompletenessExcelExporter.js) di /data/pyp untuk memantau kelengkapan penilaian per kelas & jenjang (Nursery, Kindy, Elementary) per Semester/Term: memeriksa strand mata pelajaran (All Empty vs Partial beserta daftar nama siswa yang belum terisi), ATL unit, Homeroom Comment, dan Learning Progress (Milestones + Suggestions), dilengkapi filter 'Show incomplete items only', pengecualian siswa non-aktif/resign, identifikasi guru pengampu, pintasan langsung ke tab input nilai/comment, dan paginasi chunked fetchAllRows (>1.000 baris).",
          "en": "Added an English-language 'Grade Recap' tab (PypCompletenessRecap.jsx) with multi-sheet Excel export (pypCompletenessExcelExporter.js) on /data/pyp to audit assessment completeness across PYP classes (Nursery, Kindy, Elementary) by Semester/Term: tracks Subject Strands (distinguishing All Empty vs Partial per unit and listing missing student names), Unit ATLs, Homeroom Comments, and Learning Progress (Milestones & Suggestions), with 'Show incomplete items only' filtering, inactive/resigned student exclusion, responsible teacher display, direct navigation shortcuts, and chunked fetchAllRows pagination.",
          "zh": "在 /data/pyp 新增全英文「Grade Recap」完整度汇总标签页（PypCompletenessRecap.jsx）及多工作表 Excel 导出（pypCompletenessExcelExporter.js），按学期与学段全面核查 Nursery、Kindy、Elementary 各班学科 Strand（区分完全未填与部分学生缺漏及对应单元进度）、单元 ATL、班主任评语及 Learning Progress（里程碑与建议）的填写情况，支持仅看未完成项、排除退学学生、展示任课教师、一键跳转录入与分片 fetchAllRows 分页。"
        },
        {
          "id": "Menambahkan pop-up modal HTML/React pratinjau rapor instan untuk Rapor MYP (/data/topic-new melalui MypReportPreviewModal.jsx & fetchStudentReportData) dan Rapor PYP / Conversion (/data/pyp melalui PypReportPreviewModal.jsx & fetchPypClassReportPreviewData): guru dan admin kini dapat meninjau sampul, ringkasan nilai, deskriptor kriteria, POI/ATL, strand, absensi, komentar wali kelas/mapel, Community Project, Progression, hingga Health Report serta berpindah antar siswa (Prev/Next/Dropdown) atau jenis rapor (IB PYP vs Conversion 70–100) secara langsung tanpa harus mengunduh PDF terlebih dahulu, dilengkapi tombol 1-klik 'Download PDF' di header modal.",
          "en": "Added instant HTML/React Report Preview pop-up modals for both MYP Reports (/data/topic-new via MypReportPreviewModal.jsx & fetchStudentReportData) and PYP / Conversion Reports (/data/pyp via PypReportPreviewModal.jsx & fetchPypClassReportPreviewData): teachers and admins can preview cover pages, progress summaries, criterion descriptors, POI/ATL, subject strands, attendance badges, homeroom/subject comments, Community Project, Progression, and Health Reports and switch seamlessly between students (Prev/Next/Dropdown) or report types (IB PYP vs Conversion 70–100) without downloading a PDF first, with a 1-click 'Download PDF' action right inside the modal header.",
          "zh": "为 MYP 成绩单（/data/topic-new，MypReportPreviewModal.jsx 与 fetchStudentReportData）及 PYP / 换算成绩单（/data/pyp，PypReportPreviewModal.jsx 与 fetchPypClassReportPreviewData）新增即时 HTML/React 弹窗预览功能：教师与管理员无需预先下载 PDF 即可直接在弹窗内查看封面、成绩总表、评分标准描述、POI/ATL、学科指标、考勤统计、班主任及学科评语、Community Project、升学对比及健康体检表，支持一键切换上一位/下一位学生或切换报告类型（IB PYP 与 70–100 换算成绩单），并在弹窗顶部提供一键「Download PDF」按钮。"
        },
        {
          "id": "Menambahkan opsi penilaian 'Not Graded' (PYP_NOT_GRADED di utils.js) pada pengisian Subject Strands, ATL Skills, dan Unit Overall Rating di /data/pyp: siswa yang sengaja tidak dinilai (seperti murid baru masuk di tengah semester atau cuti panjang) kini terhitung tuntas di tab Grade Recap (PypCompletenessRecap.jsx) tanpa memicu status error/parsial palsu, sementara perhitungan rata-rata semester, PDF Rapor PYP, HTML Preview Modal, serta konversi DIKNAS 70–100 tetap mengecualikan entri 'Not Graded' agar tidak memengaruhi nilai maupun tercetak di rapor.",
          "en": "Added a 'Not Graded' option (PYP_NOT_GRADED in utils.js) across /data/pyp Subject Strands, ATL Skills, and Unit Overall Rating dropdowns: intentionally ungraded students (such as mid-semester joiners or students on leave) now count as resolved in Grade Recap (PypCompletenessRecap.jsx) without triggering false missing/partial alerts, while semester averages, PYP Report PDF, HTML Preview, and DIKNAS 70–100 conversions ignore 'Not Graded' entries so they never affect scores or print on reports.",
          "zh": "在 /data/pyp 的学科指标、ATL 技能与单元总评下拉菜单中新增「Not Graded」选项（见 utils.js 中的 PYP_NOT_GRADED）：插班生或长期休假等无需评分的记录在 Grade Recap 完整度汇总（PypCompletenessRecap.jsx）中将计为已处理且不会误报缺漏，同时在学期均分计算、PYP 成绩单 PDF、HTML 预览及 DIKNAS 70–100 换算中自动忽略「Not Graded」，确保不影响成绩均值且不打印在正式成绩单中。"
        },
        {
          "id": "Menambahkan pengaturan kolom dinamis Health Report MYP per Tahun Ajaran, Kelas, dan Semester (tabel health_report_column_config pada migrations/add-health-report-column-config.sql, DATABASE_SCHEMA.md, serta helper terpusat src/lib/healthReportConfig.js): Admin dan Nurse (is_admin || is_nurse) dapat mengatur kolom Clinical & Physical Check, Growth Development, serta visibilitas tabel Immunization & Health Record per kelas atau per kelompok jenjang (SMP 7–9 / SMA 10 / All MYP) maupun menyalin dari tahun ajaran sebelumnya melalui modal 'MYP Column Settings' di /data/health_report; seluruh konfigurasi langsung tersinkron ke input form, ekspor PDF MYP satuan/ZIP (pdfGenerators.js dengan ukuran font adaptif), serta HTML Preview Modal (MypReportPreviewModal.jsx) sambil menjaga rapor historis tetap konsisten.",
          "en": "Added configurable MYP Health Report column & section visibility per Academic Year, Class, and Semester (health_report_column_config in migrations/add-health-report-column-config.sql, DATABASE_SCHEMA.md, and shared helper src/lib/healthReportConfig.js): Admin and Nurse roles (is_admin || is_nurse) can customize Clinical & Physical Check columns, Growth Development fields, and Immunization / Health Record visibility per class or level group (SMP 7–9 / SMA 10 / All MYP) or copy from the previous academic year via 'MYP Column Settings' in /data/health_report; settings sync directly across the entry form, single & class ZIP MYP PDF exports (pdfGenerators.js with adaptive header/font sizing), and the HTML Preview modal (MypReportPreviewModal.jsx) while preserving historical year-by-year consistency.",
          "zh": "新增按学年、班级与学期独立配置的 MYP 健康报告（Health Report）字段显示设置（health_report_column_config，见 migrations/add-health-report-column-config.sql、DATABASE_SCHEMA.md 与公共配置助手 src/lib/healthReportConfig.js）：管理员与校医（is_admin || is_nurse）可通过 /data/health_report 顶部的「MYP Column Settings」弹窗按班级或学段快捷组（SMP 7–9 / SMA 10 / All MYP）勾选体检项目、生长指标及 Immunization / Health Record 区块显示状态，或一键从上一学年复制配置；所有设置自动同步至录入表单、单人及全班 ZIP MYP 成绩单 PDF（含自适应表头与字号）与 HTML 预览弹窗（MypReportPreviewModal.jsx），确保往年历史报告互不干扰。"
        },
        {
          "id": "Menambahkan dialog pemroses gambar 1:1 (SquareIconCropModal.jsx menggunakan react-easy-crop & HTML5 Canvas) saat mengunggah Ikon Mata Pelajaran di /data/subject (src/app/data/subject/page.jsx): mendukung mode Crop 1:1 (geser & zoom) maupun Extend / Fit 1:1 untuk gambar non-persegi tanpa memotong bagian logo, lengkap dengan slider padding (0–25%), pilihan latar Transparan, Putih, Auto Warna Tepi, atau warna Kustom, pratinjau langsung, serta ekspor PNG 512×512 resolusi tinggi.",
          "en": "Added a 1:1 image crop & extend processor modal (SquareIconCropModal.jsx using react-easy-crop & HTML5 Canvas) when uploading Subject Icons on /data/subject (src/app/data/subject/page.jsx): supports both interactive 1:1 Crop (pan & zoom) and non-destructive 1:1 Extend / Fit for non-square icons/logos with a 0–25% padding slider, Transparent / White / Auto Edge Color / Custom background fill options, live checkerboard canvas preview, and crisp 512×512 PNG export.",
          "zh": "在 /data/subject 上传学科图标时新增 1:1 裁剪与扩展适应弹窗（SquareIconCropModal.jsx，基于 react-easy-crop 与 HTML5 Canvas）：支持互动式 1:1 裁剪（拖拽与缩放）及针对非正方形图标的无裁切 Extend / Fit 1:1 模式，可调节 0–25% 内边距并选择透明、白色、自动边缘取色或自定义背景色，提供透明棋盘格实时预览并输出高清 512×512 PNG。"
        },
        {
          "id": "Menambahkan tab baru 'Daily Attendance' pada /data/pyp (PypDailyAttendanceTab.jsx & pypAttendanceHelper.js) khusus untuk 4 kategori rapor PYP (Present, Absent, Late, Excused) yang memanfaatkan tabel kelas_attendance & API /api/kelas-attendance tanpa migrasi skema baru: dilengkapi tombol cepat All Present (batch upsert), Clear Date dengan modal konfirmasi, pencarian siswa, ringkasan harian, badge kumulatif per siswa, serta ekspor Excel multi-sheet (Ringkasan + per bulan) 4 kategori PYP; sekaligus mengintegrasikan penghitungan absensi otomatis ke tab Homeroom Comment, HTML Preview, dan PDF Rapor PYP (pypPdfGenerator.js) mulai Semester 2 Tahun Ajaran 2026/2027 ke atas dengan aturan Late terhitung sebagai Present dan Excused tidak masuk Present, paginasi fetchAllRows (>1.000 baris), guard resign_date, serta mempertahankan input manual Semester 1 (2026/2027) dan tahun sebelumnya.",
          "en": "Added a new 'Daily Attendance' tab in /data/pyp (PypDailyAttendanceTab.jsx & pypAttendanceHelper.js) tailored to the exact 4 PYP report categories (Present, Absent, Late, Excused) using the existing kelas_attendance table and /api/kelas-attendance endpoint: features batch All Present, modal-confirmed Clear Date, student search, live daily counters, per-student cumulative stats, and a 4-category multi-sheet Excel export; also integrated automatic semester attendance aggregation into Homeroom Comment, PYP Report HTML Preview, and PYP Report PDF (pypPdfGenerator.js) starting from Academic Year 2026/2027 Semester 2 onwards (counting Late toward Present while excluding Excused from Present, using fetchAllRows >1,000-row pagination and resign_date filtering) while keeping 2026/2027 Semester 1 and earlier years strictly manual.",
          "zh": "在 /data/pyp 新增「Daily Attendance」标签页（PypDailyAttendanceTab.jsx 与 pypAttendanceHelper.js），专用于对齐 PYP 成绩单的四项考勤类别（Present、Absent、Late、Excused），直接复用现有 kelas_attendance 表与 /api/kelas-attendance 接口（无需数据库迁移）：支持批量 All Present、带确认弹窗的 Clear Date、学生搜索、当日统计条、累计出勤率徽章以及四分类多工作表 Excel 导出；同时自 2026/2027 学年第 2 学期起在班主任评语、PYP 成绩单 HTML 预览及 PDF 导出（pypPdfGenerator.js）中接入自动学期汇总（Late 计入 Present、Excused 不计入 Present，支持 fetchAllRows 分页突破千行上限并按 resign_date 过滤），而 2026/2027 第 1 学期及更早学年继续完整保留手动录入。"
        },
        {
          "id": "Menambahkan fitur penggabungan mata pelajaran virtual khusus cetak rapor MYP per kelas (tabel report_merged_subject pada migrations/add-report-merged-subject.sql, DATABASE_SCHEMA.md, helper terpusat src/lib/mypMergedSubjects.js, serta panel MergedSubjectsPanel.jsx di modal Subjects halaman /data/class): memungkinkan penggabungan 2+ mapel (seperti BioChem + Physics di Grade 10 menjadi Science) lengkap dengan nama mapel gabungan kustom, perata-rataan nilai kriteria A/B/C/D 50:50 beserta kalkulasi ulang Progress Overview IB 1–7, penggabungan nama guru pengampu, pemilihan mapel sumber komentar, serta unggah/crop/extend ikon 1:1 (SquareIconCropModal) yang tersinkron di HTML Preview, PDF satuan, ZIP kelas, dan Progression DIKNAS Semester 2 sambil menjaga Cohort Ranking (/data/rank) tetap terpisah.",
          "en": "Added per-class virtual MYP Merged Report Subjects (report_merged_subject in migrations/add-report-merged-subject.sql, DATABASE_SCHEMA.md, shared helper src/lib/mypMergedSubjects.js, and MergedSubjectsPanel.jsx inside the /data/class Subjects modal): supports combining 2+ subjects (such as Grade 10 BioChem + Physics into Science) with a custom merged name, 50:50 averaged A/B/C/D criterion grades and recalculated IB 1–7 Progress Overview, combined teacher names, selectable comment source subject, and 1:1 cropped/extended icon upload (SquareIconCropModal), synced across MYP HTML Preview, single PDF, class ZIP PDF, and Semester 2 DIKNAS Progression while keeping Cohort Ranking (/data/rank) separate.",
          "zh": "新增按班级配置的 MYP 成绩单虚拟合并学科功能（migrations/add-report-merged-subject.sql 中的 report_merged_subject 表、DATABASE_SCHEMA.md、公共逻辑 src/lib/mypMergedSubjects.js 及 /data/class 学科弹窗内的 MergedSubjectsPanel.jsx）：支持将 2 门及以上学科（如 10 年级 BioChem 与 Physics 合并为 Science）在成绩单上展示为自定义合并名称，按 50:50 自动计算各维度（A/B/C/D）平均分并重算 IB 1–7 总评，自动拼接多位授课教师姓名、自由指定评语来源学科，并复用 SquareIconCropModal 上传 1:1 裁切/扩展图标；全面同步至 MYP HTML 预览弹窗、单人与全班 ZIP PDF 导出及第 2 学期 DIKNAS 升学对照表，同时保持年级排名（/data/rank）独立拆分显示。"
        }
      ],
      "changed": [
        {
          "id": "Merombak antarmuka /data/attendance-check ke gaya minimalist-ui yang konsisten dengan /data/pyp serta dukungan penuh tema Light/Dark (theme.js): mengganti tab pil & aksen ungu/shadow berat menjadi header monokrom bersih, kartu filter datar 3-kolom, tab status garis bawah, lencana pastel lembut bebas emoji, serta tabel rincian isu & progres approval L1/L2 tanpa mengubah logika API, filter, pengelompokan, maupun perhitungan durasi.",
          "en": "Refactored /data/attendance-check to match /data/pyp's minimalist-ui styling with full Light/Dark theme support (theme.js): replaced purple accents, heavy drop shadows, broken Tailwind dark: classes, and emojis with a monochrome header, flat 3-column filter card, underline status tabs, muted pastel pills, and clean L1/L2 approval sub-tables while keeping all API fetches, filters, grouping, and duration calculations intact.",
          "zh": "将 /data/attendance-check 页面重构为与 /data/pyp 一致的 minimalist-ui 风格并完整适配 Light/Dark 主题（theme.js）：移除紫色强调、重阴影、失效的 dark: 类名以及所有表情符号，改为单色简约页眉、扁平三列筛选卡片、下划线状态标签页、柔和粉彩徽章与清爽的一二级审批明细表，同时保持所有接口请求、筛选、分组与时长计算逻辑不变。"
        },
        {
          "id": "Memecah halaman monolitik /sales/uniform (src/app/sales/uniform/page.jsx) ke arsitektur modular (SalesFormTab.jsx, SalesHistoryTab.jsx, SalesReportTab.jsx, SalesActionModals.jsx, lib/uniformSalesHelpers.js, dan lib/uniformExcelExport.js) bergaya minimalist-ui dengan dukungan Light/Dark penuh (useTheme()), mengganti seluruh alert/confirm bawaan browser menjadi modal konfirmasi & notifikasi toast datar, menambahkan paginasi 25 transaksi/halaman di History dengan memoized filtering, lookup Map O(1) stok/varian/supplier, update state parsial tanpa refetch penuh setelah edit catatan/pickup/bukti, serta pengunduhan gambar bukti Excel secara paralel per batch.",
          "en": "Modularized /sales/uniform (src/app/sales/uniform/page.jsx) into SalesFormTab.jsx, SalesHistoryTab.jsx, SalesReportTab.jsx, SalesActionModals.jsx, lib/uniformSalesHelpers.js, and lib/uniformExcelExport.js with strict minimalist-ui and Light/Dark theme support (useTheme()): replaced native browser alert/confirm dialogs with toast notices and clean confirmation modals, added 25-row History pagination with single-pass memoized filtering, O(1) stock/variant/supplier Maps, targeted state updates after note/pickup/receipt edits, and batched parallel Excel receipt image fetching.",
          "zh": "将 /sales/uniform 页面拆分为模块化组件（SalesFormTab.jsx、SalesHistoryTab.jsx、SalesReportTab.jsx、SalesActionModals.jsx、lib/uniformSalesHelpers.js 与 lib/uniformExcelExport.js），全面应用 minimalist-ui 极简设计及浅/深色主题适配：用柔和提示条与确认弹窗替代浏览器原生 alert/confirm，新增每页 25 条历史记录分页与单次缓存过滤，引入 O(1) 库存与价格映射、局部状态增量刷新及 Excel 凭证并发批量下载。"
        },
        {
          "id": "Merombak & memodularisasi /stock/uniform/add (page.jsx, OrderWizardTab.jsx, PendingReceiveTab.jsx, PurchaseHistoryTab.jsx, PurchaseActionModals.jsx) serta POModal.jsx ke desain minimalist-ui penuh dengan dukungan Light/Dark (useTheme()), bebas emoji/gradasi/shadow berat: menambahkan tombol Cetak PO langsung di tab Terima Barang (draft), filter status Selesai/Dibatalkan (Void)/Semua dan pencarian + paginasi 25 baris di tab Pending & Riwayat, edit qty/harga langsung di Step 2, pilihan Universal (Semua Unit) yang konsisten di modal Tambah Item, input Tanggal & Catatan Penerimaan beserta tombol bulk 'Terima Semua Item' di modal Terima Barang, serta penggantian alert/confirm ke notifikasi toast dan modal konfirmasi hapus draft.",
          "en": "Refactored and modularized /stock/uniform/add (page.jsx, OrderWizardTab.jsx, PendingReceiveTab.jsx, PurchaseHistoryTab.jsx, PurchaseActionModals.jsx) and POModal.jsx to minimalist-ui with full Light/Dark theme support (useTheme()) and zero emojis/gradients/heavy shadows: added Print PO action for draft POs in Pending Receive, search + 25-row pagination and Selesai/Void/Semua filter in Pending & History tabs, inline qty/cost editing in Step 2, dedicated Universal unit card in Add Item modal, receipt date/notes inputs plus bulk 'Terima Semua Item' button in Receive Goods, and toast notifications + clean draft-delete confirmation modal replacing native alerts.",
          "zh": "将 /stock/uniform/add（page.jsx、OrderWizardTab.jsx、PendingReceiveTab.jsx、PurchaseHistoryTab.jsx、PurchaseActionModals.jsx）及 POModal.jsx 重构为支持浅/深色主题的 minimalist-ui 模块化架构（无表情符号、渐变与重阴影）：在待收货列表新增草稿采购单打印入口，为待收货与历史订单补全搜索、25 条分页及已完成/已作废/全部筛选，支持第二步表格内直接修改数量与单价，优化添加物品弹窗的通用商品（Universal）选择，在收货弹窗新增收货日期、备注与一键“全部收货”按钮，并以悬浮提示与确认弹窗替代原生弹窗。"
        },
        {
          "id": "Menyelaraskan /stock/uniform/po-settings, /data/uniform-supplier, dan /stock/uniform/initial (page.jsx, InitialSummaryTab.jsx, InitialHistoryTab.jsx, InitialStockModals.jsx, lib/initialStockExcelExport.js) ke desain minimalist-ui penuh dengan dukungan Light/Dark (useTheme()) bebas emoji/confirm bawaan: menambahkan pratinjau nomor PO live & pencarian/filter status supplier, mengekstrak generator laporan Excel tahunan ke modul terpisah, serta menambahkan filter Tipe Mutasi dan pencarian log pada Riwayat Mutasi Stok.",
          "en": "Aligned /stock/uniform/po-settings, /data/uniform-supplier, and /stock/uniform/initial (page.jsx, InitialSummaryTab.jsx, InitialHistoryTab.jsx, InitialStockModals.jsx, lib/initialStockExcelExport.js) to minimalist-ui with full Light/Dark theme support (useTheme()) and zero emojis or native alerts: added live PO number preview, supplier search and Active/Inactive status filtering, modularized annual Excel report generation, and added transaction type + keyword filtering in stock mutation history.",
          "zh": "将 /stock/uniform/po-settings、/data/uniform-supplier 与 /stock/uniform/initial（page.jsx、InitialSummaryTab.jsx、InitialHistoryTab.jsx、InitialStockModals.jsx 与 lib/initialStockExcelExport.js）统一重构为支持浅/深色主题的 minimalist-ui 极简模块化设计：新增采购单编号实时预览、供应商搜索与状态筛选、独立年度库存 Excel 导出模块以及流水类型与关键词检索。"
        },
        {
          "id": "Menyelaraskan kolom Attendance Summary pada tab Homeroom Comment di /data/pyp agar sama persis dengan cetakan PDF rapor PYP (pypPdfGenerator.js): menghapus input Sick yang tidak dipakai pada rapor PYP serta menyeragamkan urutan dan warna badge menjadi Absent, Present, Late, dan Excused, serta mengganti judul modal 'Nursery Learning Progression' & 'Print Nursery Learning Progression' menjadi 'Learning Progression' & 'Print Learning Progression'.",
          "en": "Aligned the Attendance Summary fields in the /data/pyp Homeroom Comment tab with the PYP Report PDF (pypPdfGenerator.js) by removing the unused Sick input and matching the 4-field order and badge colors (Absent, Present, Late, Excused), and renamed the modal titles from 'Nursery Learning Progression' / 'Print Nursery Learning Progression' to 'Learning Progression' / 'Print Learning Progression'.",
          "zh": "将 /data/pyp「Homeroom Comment」标签页中的考勤汇总字段与 PYP 成绩单 PDF（pypPdfGenerator.js）完全对齐：移除未使用的 Sick 输入框并将字段顺序与配色统一为 Absent、Present、Late 与 Excused，同时将弹窗标题由「Nursery Learning Progression」与「Print Nursery Learning Progression」更名为「Learning Progression」与「Print Learning Progression」。"
        },
        {
          "id": "Menyelaraskan tata letak halaman /data/rank ke pola standar minimalist-ui workspace (/data/attendance-check & /data/pyp): menggunakan kanvas full-width di dalam DataLayout, header dokumen dengan ikon monokrom datar, kartu filter 4-kolom dengan auto-seleksi tahun ajaran MYP terbaru & Semester 1, tab garis bawah (underline tabs), urutan kartu Top 3 Achievers yang berurutan 1–2–3, header mapel tabel yang dapat wrap terbaca tanpa terpotong '8..', serta legenda level kriteria dan persentase distribusi IB 1–7.",
          "en": "Aligned the /data/rank page layout to the standardized full-width minimalist-ui workspace pattern (/data/attendance-check & /data/pyp): full-width layout inside DataLayout, clean workspace header, symmetric 4-column filter card with auto-selected latest MYP academic year & Semester 1, underline view tabs, natural 1st–2nd–3rd Top Achievers ordering, wrapped readable subject table headers, and explicit criteria level legend + percentage shares on the IB 1–7 distribution.",
          "zh": "将 /data/rank 页面布局统一重构为与 /data/attendance-check、/data/pyp 一致的全宽 minimalist-ui 工作区样式：适配 DataLayout 全宽显示、简约页眉与四列对称筛选卡片（自动预选最新 MYP 学年与第 1 学期）、下划线切换标签页、按 1–2–3 顺序排列的前三名卡片、可自动换行显示全称的学科表头以及 IB 1–7 分布占比与维度颜色图例。"
        },
        {
          "id": "Mengotomatiskan perhitungan rekap absensi siswa pada cetak PDF rapor MYP satuan & ZIP (pdfGenerators.js) serta tab Homeroom Mentor Comments di /data/topic-new (page.jsx) langsung dari absensi harian kelas (kelas_attendance): memakai paginasi chunked fetchAllRows agar aman di atas 1.000 baris, membagi rentang Semester 1 (Jul–Des) & Semester 2 (Jan–Jun) dengan guard tanggal resign siswa, memetakan status terlambat/ijin/pulang_cepat tetap terhitung sebagai Present selain badge Late/Excused masing-masing, tetap fallback ke nilai manual mentor_comment untuk kelas historis tanpa log harian, serta menaikkan batas karakter komentar dari 600 menjadi 1.500 karakter di seluruh modul komentar & AI /data/topic-new.",
          "en": "Automated MYP semester attendance summaries in single & class ZIP PDF report cards (pdfGenerators.js) and the /data/topic-new Homeroom Mentor Comments tab (page.jsx) directly from Daily Attendance (kelas_attendance): uses chunked fetchAllRows pagination to handle >1,000 rows cleanly, scopes Semester 1 (Jul–Dec) and Semester 2 (Jan–Jun) with student resign-date filtering, counts terlambat, ijin, and pulang_cepat toward Present alongside their Late/Excused badges, falls back seamlessly to manual mentor_comment values when no daily attendance logs exist, and raised comment limits from 600 to 1,500 characters across /data/topic-new comment editors and AI assistants.",
          "zh": "在 /data/topic-new 的单人与全班 ZIP MYP 成绩单 PDF（pdfGenerators.js）及 Homeroom Mentor Comments 标签页（page.jsx）中接入班级每日考勤（kelas_attendance）自动汇总：通过分片 fetchAllRows 分页支持突破 1,000 行截断，按第 1 学期（7–12 月）与第 2 学期（1–6 月）并结合离校日期统计，将 terlambat、ijin 与 pulang_cepat 同步计入 Present 并保留 Late/Excused 计数；若历史学年无每日考勤则自动回退读取 mentor_comment 历史手动数据；同时将 /data/topic-new 各评语输入框与 AI 润色/生成器的字数上限由 600 提升至 1,500 字符。"
        },
        {
          "id": "Mengotomatiskan perhitungan 'Unit Overall Rating' di Unit & ATL Assessment Matrix (/data/pyp), cetak PDF rapor PYP, dan modal HTML Preview langsung dari rata-rata ATL unit (skala 1–4 pembulatan Math.round melalui resolveEffectiveUnitRating di utils.js): guru tetap dapat melakukan override manual yang ditandai dengan badge 'Manual', nilai auto pembanding, nama guru pengubah, dan tombol 1-klik 'Reset' maupun 'Sync / Reset All to Auto', disertai migrasi kolom is_manual_override, override_by_name, dan auto_rating pada tabel pyp_unit_assessment (DATABASE_SCHEMA.md & add-manual-override-to-pyp-unit-assessment.sql) serta fallback aman sebelum migrasi dijalankan.",
          "en": "Automated 'Unit Overall Rating' calculation across the /data/pyp Unit & ATL Assessment Matrix, PYP Report PDF, and HTML Preview modal from each unit's linked ATL skills (1–4 Math.round average via resolveEffectiveUnitRating in utils.js): teachers can still manually override any student's unit rating, displaying a clear 'Manual' badge, reference auto value, overriding teacher's name, and 1-click 'Reset' / 'Sync / Reset All to Auto', backed by new schema columns is_manual_override, override_by_name, and auto_rating on pyp_unit_assessment (migrations/add-manual-override-to-pyp-unit-assessment.sql & DATABASE_SCHEMA.md) with a graceful pre-migration fallback.",
          "zh": "为 /data/pyp 的「Unit & ATL Assessment Matrix」弹窗、PYP 成绩单 PDF 与 HTML 预览弹窗新增「Unit Overall Rating」自动计算功能（通过 utils.js 中的 resolveEffectiveUnitRating 按该单元关联 ATL 技能的 1–4 分四舍五入均值自动得出）：教师仍可手动修改并保留覆盖结果，系统会明确标识「Manual」徽章、自动参考值、修改教师姓名，并提供一键「Reset」与批量「Sync / Reset All to Auto」功能；同步在 pyp_unit_assessment 新增 is_manual_override、override_by_name 与 auto_rating 字段（migrations/add-manual-override-to-pyp-unit-assessment.sql 与 DATABASE_SCHEMA.md）并兼容未执行迁移前的平稳降级。"
        },
        {
          "id": "Mewajibkan pengisian keterangan tertulis (other_reason) pada /data/attendance-form, /data/attendance-excuses, serta endpoint POST/PUT /api/attendance/excuses untuk kategori 'Traffic Jam / Transportation Issue' (traffic_jam), 'Sick / Unwell' (sick), dan 'Family / Personal Matter' (family_personal & personal_family) selain 'Other': didukung kolom baru leave_types.requires_reason (migrations/add-requires-reason-to-leave-types.sql & DATABASE_SCHEMA.md), helper terpusat categoryRequiresReason di attendanceExcuseRules.js, placeholder kontekstual multibahasa (id/en/zh), badge 'Wajib Keterangan' serta toggle admin pada /data/attendance-leave dengan fallback aman tanpa mengganggu data pengajuan lama yang sudah tersimpan.",
          "en": "Required written explanation details (other_reason) on /data/attendance-form, /data/attendance-excuses, and POST/PUT /api/attendance/excuses for 'Traffic Jam / Transportation Issue' (traffic_jam), 'Sick / Unwell' (sick), and 'Family / Personal Matter' (family_personal & personal_family) in addition to 'Other': backed by a new leave_types.requires_reason column (migrations/add-requires-reason-to-leave-types.sql & DATABASE_SCHEMA.md), shared categoryRequiresReason helper in attendanceExcuseRules.js, contextual multilingual placeholders (id/en/zh), and a 'Wajib Keterangan' badge + toggle on /data/attendance-leave with graceful pre-migration fallback while keeping historical submissions untouched.",
          "zh": "在 /data/attendance-form、/data/attendance-excuses 及后端 POST/PUT /api/attendance/excuses 接口中为「Traffic Jam / Transportation Issue」（traffic_jam）、「Sick / Unwell」（sick）及「Family / Personal Matter」（family_personal 与 personal_family）等类别强制要求填写书面说明（other_reason）：新增 leave_types.requires_reason 字段与迁移脚本（migrations/add-requires-reason-to-leave-types.sql 与 DATABASE_SCHEMA.md）、attendanceExcuseRules.js 统一校验规则、多语言情景输入框提示以及 /data/attendance-leave 配置页「Wajib Keterangan」标识与开关，兼容迁移前平滑降级且不影响历史已提交记录。"
        },
        {
          "id": "Mewajibkan lampiran dokumen pendukung (requires_upload = true) untuk kategori 'Incidental Leave' (incidental_leave) pada tabel leave_types beserta migrasi SQL (require-upload-for-incidental-leave.sql), serta menambahkan validasi server-side terhadap leave_types.requires_upload di endpoint POST /api/attendance/excuses dan PUT /api/attendance/excuses/[id].",
          "en": "Made supporting document upload mandatory (requires_upload = true) for 'Incidental Leave' (incidental_leave) in leave_types (migrations/require-upload-for-incidental-leave.sql) and enforced leave_types.requires_upload server-side in POST /api/attendance/excuses and PUT /api/attendance/excuses/[id].",
          "zh": "将请假类别「Incidental Leave」（incidental_leave）的附件要求调整为强制上传证明文件（requires_upload = true，见 migrations/require-upload-for-incidental-leave.sql），并在 POST /api/attendance/excuses 与 PUT /api/attendance/excuses/[id] 接口中补充服务端强制校验。"
        },
        {
          "id": "Menambahkan cap sekolah pada halaman pertama (tanda tangan Kepala Sekolah) di cetak PDF rapor MYP serta modal HTML Preview (pdfGenerators.js & MypReportPreviewModal.jsx), sekaligus memisahkan slot cap SMP (stamp_url) dan cap SMA (stamp_url_sma) di /settings/unit beserta pengaturan opsional jenjang cap per kelas (kelas.stamp_level: Auto/SMP/SMA) di /data/class melalui migrasi add-stamp-level-and-sma-stamp.sql agar kelas SMA (Grade 10–12) tidak keliru memakai cap SMP sebelum cap SMA di-upload.",
          "en": "Added the school stamp alongside the Principal Signature on Page 1 of the MYP Report PDF and HTML Preview modal (pdfGenerators.js & MypReportPreviewModal.jsx), and introduced separate SMP (stamp_url) and SMA (stamp_url_sma) stamp slots in /settings/unit plus optional per-class stamp level selection (kelas.stamp_level: Auto/SMP/SMA) in /data/class (migrations/add-stamp-level-and-sma-stamp.sql & DATABASE_SCHEMA.md) so SMA classes (Grade 10–12) never fall back to the SMP stamp.",
          "zh": "为 MYP 成绩单 PDF 首页（校长签名处）及 HTML 预览弹窗（pdfGenerators.js 与 MypReportPreviewModal.jsx）新增学校公章叠加渲染，并在 /settings/unit 拆分初中公章（stamp_url）与高中公章（stamp_url_sma）上传位，配合 /data/class 班级维度公章学段配置（kelas.stamp_level：自动/SMP/SMA，见 migrations/add-stamp-level-and-sma-stamp.sql 与 DATABASE_SCHEMA.md），确保高中班级（10–12 年级）在高中公章未上传前不会误印初中公章。"
        },
        {
          "id": "Mengubah label kolom 'BP' menjadi 'BLOOD PRESSURE' / 'Blood Pressure' pada bagian Physical Check Health Report PYP di cetak PDF dan HTML Preview (pypPdfGenerator.js, PypReportPreviewModal.jsx, & cabang PYP pada pdfGenerators.js) agar lebih jelas bagi orang tua dan siswa.",
          "en": "Renamed the 'BP' column header to 'BLOOD PRESSURE' / 'Blood Pressure' in the PYP Health Report Physical Check table across PDF generation and HTML Preview (pypPdfGenerator.js, PypReportPreviewModal.jsx, and the PYP branch of pdfGenerators.js) for clearer readability.",
          "zh": "将 PYP 健康报告体检表（Physical Check）中的缩写列标题「BP」更名为完整的「BLOOD PRESSURE」/「Blood Pressure」（涵盖 pypPdfGenerator.js、PypReportPreviewModal.jsx 及 pdfGenerators.js 的 PYP 分支），便于家长与学生清晰阅读。"
        },
        {
          "id": "Menampilkan label eksplisit 'N/A — (Not applicable)' pada HTML Preview Rapor PYP (PypReportPreviewModal.jsx) dan 'N/A - (Not applicable)' pada PDF Rapor PYP (pypPdfGenerator.js) untuk setiap Unit Overall Rating, ATL Skill, maupun Subject Strand yang seluruh unitnya berstatus 'Not Graded' (tetap tidak memengaruhi rata-rata jika hanya sebagian unit yang 'Not Graded' dan tetap dikecualikan dari Conversion Report 70–100).",
          "en": "Updated PYP Report HTML Preview (PypReportPreviewModal.jsx) and PYP Report PDF (pypPdfGenerator.js) to display 'N/A — (Not applicable)' / 'N/A - (Not applicable)' for any Unit Overall Rating, ATL Skill, or Subject Strand resolved as 'Not Graded' (while continuing to average only scored units when partially graded and keeping 'Not Graded' excluded from DIKNAS 70–100 conversions).",
          "zh": "调整 PYP 成绩单 HTML 预览弹窗（PypReportPreviewModal.jsx）及 PDF 导出（pypPdfGenerator.js）：当某单元总评、ATL 技能或学科 Strand 的有效结果为「Not Graded」时，成绩单中将明确显示「N/A — (Not applicable)」/「N/A - (Not applicable)」（若部分单元有评分则仅按有评分单元计算均值，且 DIKNAS 70–100 换算成绩单仍保持忽略处理）。"
        },
        {
          "id": "Menghapus atribut capture=\"environment\" pada keempat input unggah foto portal mobile Vendor Cleaning Checklist (cpanel-vendor-checklist/index.php: Foto Before, Foto After, Foto Perbaikan Revisi, dan Foto Bukti Penanganan Komplain) agar browser HP menampilkan pilihan Kamera maupun Galeri, memperjelas label slot unggah, serta mereset nilai input setelah foto dipilih agar pemilihan ulang gambar yang sama tetap terdeteksi.",
          "en": "Removed capture=\"environment\" from all four photo upload inputs in the mobile Vendor Cleaning Checklist portal (cpanel-vendor-checklist/index.php: Foto Before, Foto After, Revision Photo, and Complaint Resolution Photo) so mobile browsers allow selecting from either Camera or Photo Gallery, updated the slot helper labels, and reset input values after selection so re-picking the same file works reliably.",
          "zh": "移除移动端保洁外包商核查门户（cpanel-vendor-checklist/index.php）中全部四个图片上传框（Foto Before、Foto After、整改重拍与投诉处理凭证）的 capture=\"environment\" 属性，使手机浏览器可自由选择相机拍照或从相册（Gallery）选取图片，并同步更新槽位提示文字及清空已选文件值以便重复选择同一图片。"
        },
        {
          "id": "Menyesuaikan batas karakter Subject Comments beserta modal AI Generator & AI Refine di /data/topic-new (src/app/data/topic-new/page.jsx) menjadi maksimal 630 karakter, sementara Grade Mentor Comments tetap dipertahankan maksimal 1.500 karakter.",
          "en": "Adjusted Subject Comments along with the Subject Comment AI Generator and AI Refine modals on /data/topic-new (src/app/data/topic-new/page.jsx) to a 630-character limit while keeping Grade Mentor Comments at 1,500 characters.",
          "zh": "将 /data/topic-new（src/app/data/topic-new/page.jsx）中学科评语（Subject Comments）及其 AI 生成与润色弹窗的字数上限调整为 630 字符，同时保持班主任评语（Grade Mentor Comments）上限为 1,500 字符。"
        },
        {
          "id": "Menyelaraskan tampilan halaman /data/class (src/app/data/class/page.jsx & MergedSubjectsPanel.jsx) ke gaya Minimalist UI yang seragam dengan /data/pyp: mengganti header ke format breadcrumb monospaced & kotak ikon, merapikan toolbar filter 4-kolom berlabel jelas, menerapkan token warna theme Light/Dark secara menyeluruh (menghapus class dark:* non-aktif serta warna hex statis termasuk teks tabel & lencana), menyamakan tampilan badge Jenjang Cap (Stamp SMP/SMA) antara Grid View & Table View, memperbaiki seluruh 5 modal agar mengirimkan prop title & size yang benar (menghapus header duplikat), menghilangkan emoji dengan ikon FontAwesome, serta mengganti confirm() bawaan browser menjadi modal konfirmasi datar.",
          "en": "Aligned /data/class (src/app/data/class/page.jsx & MergedSubjectsPanel.jsx) to the standardized Minimalist UI styling matching /data/pyp: adopted the monospace breadcrumb & icon box header, added labeled 4-column filter controls, migrated all badges, rows, and buttons to Light/Dark useTheme() tokens (removing non-functional Tailwind dark:* classes and hardcoded hex light badges), added Report Stamp (SMP/SMA) badge parity in Grid View, fixed all 5 <Modal> dialogs to pass proper title and size props (eliminating duplicate empty modal headers), replaced emojis with crisp FontAwesome icons, and replaced native confirm() dialogs with a clean minimalist confirmation modal.",
          "zh": "将 /data/class 页面（src/app/data/class/page.jsx 与 MergedSubjectsPanel.jsx）全面对齐与 /data/pyp 一致的 Minimalist UI 设计标准：改用等宽面包屑与图标徽章页眉、补齐带清晰标签的四列筛选卡片、全面改用支持浅/深色模式的 useTheme() 动态配色（移除失效的 dark:* 类名及写死亮色 hex）、在网格视图与表格视图同步展示学段公章标签（Stamp SMP/SMA）、修复全部 5 个弹窗的 title 与 size 传参（消除空白重复标题栏）、以矢量图标替代所有表情符号，并用极简确认弹窗替换浏览器原生 confirm()。"
        }
      ],
      "fixed": [
        {
          "id": "Memperbaiki bug kritikal pada /sales/uniform: alokasi pemotongan stok berdasarkan supplier yang tersedia saat melunasi transaksi dari History (tidak lagi mengunci supplier_id = null), kunci atomik & pengecekan transaksi duplikat saat pelunasan maupun void, pengembalian stok void per baris transaksi asli serta refresh stok real-time setelah void/pelunasan, validasi total stok keranjang yang menggabungkan baris item identik, penghapusan transaksi pending duplikat dari modal Konfirmasi Pembayaran, rentang tanggal WIB (+07:00) penuh pada Laporan Penjualan, paginasi chunked fetchAllRows untuk daftar siswa/transaksi/item (>1.000 baris Supabase), tampilan nama siswa di modal Konfirmasi (user_name), penghapusan konflik max={today} pada tanggal pengambilan mendatang, penanganan lampiran bukti PDF & label metode bayar pada ekspor Excel, kalkulasi margin Promo Free yang akurat, ketersediaan label seragam/ukuran non-aktif pada kwitansi lama (KwitansiModal & DetailTransaksiModal), serta pembacaan izin localStorage yang aman saat SSR.",
          "en": "Fixed critical and functional bugs in /sales/uniform: supplier-aware stock allocation when marking History sales as paid (no longer hardcoding supplier_id: null), atomic status transitions with duplicate-txn guards and full post-void stock reversal + live stock refresh, aggregated cart stock validation across duplicate lines, explicit saleId tracking + cart clearing to prevent duplicate pending sales from the Confirm modal, exact WIB (+07:00) date-range bounds for Reports and default dates, chunked fetchAllRows pagination for students/sales/sale items (immune to Supabase's 1,000-row cap), corrected student name rendering in Confirm modal (user_name), removed conflicting max={today} constraint on future pickup dates, safe PDF receipt & payment-method handling in Excel export, accurate Free Promo margin calculation, retained inactive uniforms/sizes for historical receipts (KwitansiModal & DetailTransaksiModal), and SSR-safe permission initialization.",
          "zh": "修复 /sales/uniform 多项核心缺陷：历史订单确认付款时按实际可用供应商库存扣减（不再硬编码 supplier_id: null）、付款与作废增加原子状态锁与防重复扣减/退库校验并在作废后实时刷新库存、合并购物车相同商品与供应商的累计库存校验、绑定确切 saleId 避免重复生成待付款订单、修复报表与默认日期的 WIB（+07:00）时区边界、为学生/订单/明细查询全面补齐 fetchAllRows 分页以防千行截断、修复确认弹窗学生姓名缺失、移除自提日期与未来的冲突 max 限制、修复 Excel 导出含 PDF 凭证及多种支付方式标签异常、修正免费促销利润显示，并在旧收据打印及权限加载中保留停用商品映射与 SSR 安全性。"
        },
        {
          "id": "Memperbaiki modul PO & Penerimaan Seragam (/stock/uniform/add & POModal.jsx): menampilkan banner error & notifikasi toast global yang sebelumnya tidak dirender, menghapus checkbox Update HPP non-fungsional di pembuatan PO dan menyinkronkan state variants saat HPP benar-benar diperbarui ketika Terima Barang, menghapus validasi unitId tersembunyi di Step 1, menjaga race-condition cek stok item via counter request & paginasi fetchAllRows, membersihkan header receipt kosong dan memblokir edit pada PO yang sudah di-void beserta created_by pada Edit Receipt, memperbaiki colSpan tabel detail riwayat (6 kolom) + query paralel di openHistory, menggunakan fetchAllRows di loadPending & loadHistoryList, penguncian optimistik urutan nomor PO, void PO spesifik-supplier yang mencatat reversal ledger bertanda negatif beserta voided_by tanpa menghapus histori penerimaan, serta memperbaiki tanggal YYYY-MM-DD, deskripsi default, dan menghapus baris kosong ':' pada POModal.jsx.",
          "en": "Fixed PO & Goods Receipt workflow (/stock/uniform/add & POModal.jsx): rendered global error banners and success/error toast notifications, removed the non-functional Update HPP checkbox from PO creation while syncing local variants state when HPP updates during Goods Receipt, removed the hidden unitId validation blocker, added request-counter race protection and fetchAllRows pagination on item stock lookups/pending/history lists, cleaned up empty orphan receipt headers and blocked receipt edits on voided POs with created_by audit tracking, fixed the 6-column empty row colSpan and parallelized openHistory queries, added optimistic locking on PO numbering, enforced supplier-specific negative reversal ledgers + voided_by on PO void without deleting receipt history, and fixed YYYY-MM-DD date parsing, default description, and empty ':' summary rows in POModal.jsx.",
          "zh": "修复采购单与收货管理模块（/stock/uniform/add 与 POModal.jsx）：补齐全局错误横幅与操作提示渲染、移除下单阶段无效的 Update HPP 勾选并在实际收货更新 HPP 后同步刷新本地价格映射、移除隐藏的 unitId 必填误拦、为库存查询与待收货/历史列表补全防竞态标识与 fetchAllRows 分页、在修改收货清零全部明细时自动清理空收货单头并禁止修改已作废 PO 的收货记录同时补全 created_by、修正详情表 6 列 colSpan 并行加载历史详情、为编号分配增加乐观锁、作废 PO 时保留原始收货记录并按供应商写入负向冲销流水与 voided_by 审计字段，以及修复 POModal.jsx 中的日期解析、默认说明文本和多余空白 ':' 汇总行。"
        },
        {
          "id": "Memperbaiki integritas stok, master data, & dokumentasi domain seragam (/stock/uniform/audit, /stock/uniform/initial, /stock/uniform/po-settings, /data/uniform, /data/uniform-supplier, /data/user, /dashboard/purchasing, & DATABASE_SCHEMA.md): menampilkan tabel antrean item Stock Awal yang sebelumnya hilang (termasuk edit qty inline, penggabungan item duplikat, hapus baris, dan opsi unit Universal), memunculkan error fetchStockData serta validasi bilangan bulat dan jendela paginasi deterministik di /stock/uniform/initial plus fetchAllRows pada query purchase/receipt di Excel export, memperbaiki error tersembunyi & pratinjau NaN pada modal Reset serta sanitasi slash prefix di /stock/uniform/po-settings, menambahkan validasi email, lock toggle status, error modal terisolasi, penanganan kode unik 23505, & modal konfirmasi hapus di /data/uniform-supplier, menerapkan validasi stok negatif per supplier pada adjust/init, rentang WIB & penghapusan Math.max(0, qty) pada Excel tahunan, realokasi sale-only yang akurat di /stock/uniform/audit, pelestarian varian non-aktif & SKU/barcode di /data/uniform, cek hapus user di /data/user, pembersihan query mock /dashboard/purchasing, serta penyelarasan Domain 11 DATABASE_SCHEMA.md.",
          "en": "Fixed stock integrity, master data, and Domain 11 schema across uniform modules (/stock/uniform/audit, /stock/uniform/initial, /stock/uniform/po-settings, /data/uniform, /data/uniform-supplier, /data/user, /dashboard/purchasing, & DATABASE_SCHEMA.md): rendered the missing Pending Initial Stock queue table in /stock/uniform/initial (with inline qty edit, duplicate-item merge, row removal, and Universal unit option), surfaced fetchStockData errors, added integer validation, deterministic pagination windowing, and paginated purchase/receipt queries in Excel export; fixed hidden reset validation errors, NaN sequence preview, and slash-trimmed prefix sanitization in /stock/uniform/po-settings; added email validation, inline toggle locking, isolated modalError, 23505 duplicate-code handling, and confirmation modal delete in /data/uniform-supplier; plus supplier-scoped negative stock guards, sales-only audit reallocation, inactive variant preservation, user FK delete checks, purchasing dashboard cleanup, and Domain 11 schema docs.",
          "zh": "全面修复校服库存台账、基础资料与文档（/stock/uniform/audit、/stock/uniform/initial、/stock/uniform/po-settings、/data/uniform、/data/uniform-supplier、/data/user、/dashboard/purchasing 与 DATABASE_SCHEMA.md）：修复 /stock/uniform/initial 页面待提交期初库存队列未渲染明细表的问题（支持行内改数、重复合并、删行及通用学部），补齐加载失败提示、整数校验、稳定分页窗口以及 Excel 导出中的采购/收货单全量分页；修复 /stock/uniform/po-settings 重置弹窗报错不可见、NaN 预览及前缀斜杠冗余；补全 /data/uniform-supplier 邮箱校验、开关并发锁、弹窗独立报错、唯一索引冲突与自定义删除确认；并整合供应商审计精确重分配、基础资料停用尺码保留、用户外键删除阻断及第 11 域表结构文档同步。"
        },
        {
          "id": "Memperbaiki dukungan override pengajar per kelas (detail_kelas.teacher_user_id) dan batas paginasi >1.000 baris Supabase pada /data/topic-new (tab Assessment, modal tambah/edit Assessment, filter kelas per mapel/report/comment, UnitGradeRecap, CommunityProjectTab, dan ekspor ZIP rapor kelas) serta /teacher/assessment_submission: memfilter assessment agar pengajar pengganti per kelas hanya melihat kelas & nilai yang menjadi tanggung jawabnya dan pemilik default mapel tidak melihat kelas yang telah di-override ke guru lain, menampilkan nama guru pengajar kelas aktual (bukan hanya pemilik default subject_user_id), membuka hak akses edit/sinkronisasi Classroom (canEdit) berdasarkan pengajar efektif kelas, memperbaiki bug label kelas '-' pada fetchDetailKelasForAssessment, mereset filter kelas kedaluwarsa saat berpindah tahun ajaran, serta menerapkan chunked fetchAllRows pada query assessment_grades dan detail_siswa.",
          "en": "Fixed per-class teacher override handling (detail_kelas.teacher_user_id) and Supabase's 1,000-row query truncation across /data/topic-new (Assessment tab, assessment form options, subject/report/comment class filters, UnitGradeRecap, CommunityProjectTab, and class report ZIP PDF generation) and /teacher/assessment_submission: filtered assessments and classes by class-level teacher_user_id overrides before falling back to subject_user_id, displayed the actual class teacher name and granted effective-teacher canEdit access on Assessment cards/list and ZIP report cards, fixed '-' class labels in fetchDetailKelasForAssessment, cleared stale class filters across academic year switches, and applied chunked fetchAllRows pagination for assessment_grades and detail_siswa.",
          "zh": "修复 /data/topic-new（评估标签页、评估表单下拉、按学科/成绩单/评语筛选班级、UnitGradeRecap、CommunityProjectTab 与班级成绩单 ZIP 导出）及 /teacher/assessment_submission 中按班指定代课教师字段（detail_kelas.teacher_user_id）未生效与 Supabase 千行截断问题：非管理员教师按班级覆盖优先、学科默认教师兜底的规则隔离评估与班级访问权限，正确显示实际授课教师姓名并为有效授课教师开放 Classroom 同步与编辑权限（canEdit），修复 fetchDetailKelasForAssessment 班级名显示为 '-' 及跨学年切换残留旧班级筛选的问题，并为 assessment_grades 与 detail_siswa 补全分片 fetchAllRows 分页。"
        },
        {
          "id": "Memperbaiki logika pencocokan unit & progres perkembangan pada tab Grade Recap /data/pyp (PypCompletenessRecap.jsx, pypCompletenessExcelExporter.js, & page.jsx): menyelaraskan pembacaan properti kelasId/yearName (yang sebelumnya membaca u.kelas_id sehingga kolom ATL Units selalu menampilkan 'No ATL' dan rincian strand per unit kosong), mengubah validasi kelengkapan Learning Progress Milestones per term agar menghitung siswa yang sudah memiliki minimal 1 milestone bernilai > 0 (bukan mewajibkan 100% kriteria kumulatif setahun terisi di Term 1), serta menambahkan paginasi fetchAllRows pada query pyp_unit dan pypatlsunit.",
          "en": "Fixed unit lookup and Learning Progress milestone detection in /data/pyp Grade Recap (PypCompletenessRecap.jsx, pypCompletenessExcelExporter.js, and page.jsx): normalized pypUnitsList matching to use camelCase kelasId and yearName instead of undefined kelas_id (which caused ATL Units to show 'No ATL' and hid per-unit strand breakdowns), updated Term milestone completeness to check for at least 1 scored milestone (> 0) rather than requiring all year-long cumulative criteria in Term 1, and added fetchAllRows pagination for pyp_unit and pypatlsunit.",
          "zh": "修复 /data/pyp「Grade Recap」标签页中的单元匹配与 Learning Progress 里程碑判定缺陷（PypCompletenessRecap.jsx、pypCompletenessExcelExporter.js 与 page.jsx）：将单元筛选从不存在的 u.kelas_id 统一修正为驼峰属性 kelasId 与 yearName（解决 ATL Units 全班显示 'No ATL' 及单元分项缺失的问题），将分学期里程碑完成判定由强制全学年指标全填调整为当前学期至少有 1 项评分（> 0），并为 pyp_unit 与 pypatlsunit 补全 fetchAllRows 分页。"
        },
        {
          "id": "Memperbaiki seluruh bug pada /data/attendance-form beserta endpoint terkait (/api/attendance/report, /api/attendance/excuses/[id], /data/attendance-approvals, & /data/attendance-excuses): mereset file terkompresi (processedFile) & memvalidasi ulang lampiran wajib saat kategori berubah di ExcuseModal, menambahkan verifikasi kepemilikan/approver/admin pada DELETE /api/attendance/excuses/[id], mencegah pengajuan rejected & temporary_exit menimpa original_issues hari kerja menjadi 'absent' palsu di report API, menyelaraskan hitung mundur kuota cuti & indikator loading pada mode Edit beserta race-condition guard, menyembunyikan tombol Temporary Exit pada peran Part-Time/Vendor, mengamankan clear picker bulan & banner error/Retry pada loadData, menggunakan timezone WIB (+07:00) pada batas tanggal hari ini di report API & frontend, mengizinkan pemilihan ulang file yang sama, serta mengganti class Tailwind dark: dengan warna useTheme().",
          "en": "Fixed bugs across /data/attendance-form and its supporting attendance APIs (/api/attendance/report, /api/attendance/excuses/[id], /data/attendance-approvals, and /data/attendance-excuses): cleared stale compressed processedFile state and re-validated required attachments when switching excuse categories in ExcuseModal, added caller ownership/approver/admin authorization to DELETE /api/attendance/excuses/[id], preserved original_issues and prevented rejected/temporary_exit submissions from corrupting full-day attendance status into fake 'absent' rows in the report API, loaded leave quota automatically in Edit mode with loading indicator and race-condition guards, hid Temporary Exit for Part-Time/Vendor exempt roles, guarded cleared month inputs with Retry error banners, enforced WIB (+07:00) today/date calculations, reset file input values for re-selecting cleared files, and replaced broken Tailwind dark: classes with useTheme() colors.",
          "zh": "全面修复 /data/attendance-form 及相关考勤接口缺陷（/api/attendance/report、/api/attendance/excuses/[id]、/data/attendance-approvals 与 /data/attendance-excuses）：切换请假类别时同步重置压缩缓存文件 processedFile 并重新校验必填附件；为 DELETE /api/attendance/excuses/[id] 补全提交人/审批人/管理员权限校验；在报表接口中保留原始考勤异常 original_issues 并防止被驳回或临时外出（temporary_exit）记录覆盖为虚假的缺勤（absent）；编辑弹窗打开即自动加载年假额度并修复加载状态死代码与竞态条件；对 Part-Time/Vendor 免填角色隐藏临时外出按钮；防止清空月份选择器引发 NaN 请求并新增错误重试横幅；统一前端与接口按 WIB（+07:00）计算当天日期边界；支持清除后重选同名文件，并将失效的 Tailwind dark: 类名替换为 useTheme() 主题色。"
        },
        {
          "id": "Memperbaiki rumus IB, paginasi, filter unit, & UI pada halaman Cohort Ranking /data/rank (src/app/data/rank/page.jsx): menyamakan kalkulasi nilai kriteria A/B/C/D dari Math.max menjadi pembulatan rata-rata (Math.round(avg)) agar identik dengan rapor PDF resmi MYP, menerapkan fetchAllRows untuk detail_siswa/assessment/assessment_grades, membatasi tahun ajaran & kelas khusus unit MYP (is_myp = true), menyertakan assessment_semester = 0 untuk mapel Community Project, menyaring siswa resign berbasis tanggal resign (resign_date <= year.end_date) pada tahun ajaran terkait maupun school benchmark sambil tetap mempertahankan riwayat nilai mereka di tahun ajaran sebelumnya, menjaga Class Mean Average agar tidak terdilusi oleh nilai null/0, memperbaiki badge podium & tie-ranking serta highlight peringkat, menampilkan profil kriteria Kelas vs Sekolah di tab 03 bersama pembaruan auto-load, dan menambahkan pembatasan akses untuk role guru/staf/admin.",
          "en": "Fixed IB grade calculation, pagination, unit filtering, and analytics UI on /data/rank (src/app/data/rank/page.jsx): aligned per-criterion A/B/C/D aggregation from Math.max to rounded average (Math.round(avg)) matching the official MYP report card PDF, applied chunked fetchAllRows across detail_siswa/assessment/assessment_grades, restricted year/class dropdowns and school benchmarks strictly to MYP units (is_myp = true), included semester = 0 assessments for Community Project subjects, excluded students whose resign_date falls on or before the selected academic year end_date across both class rankings and school benchmarks while preserving their prior academic year records, prevented null averages from diluting Class Mean Average, fixed Top 3 podium tie badges and rank highlights, rendered Class vs School criterion comparisons on Tab 03 with full dependency auto-refresh, and added staff/teacher/admin role access protection.",
          "zh": "全面修复 /data/rank 班级排名页面的 IB 计算逻辑、分页与界面缺陷（src/app/data/rank/page.jsx）：将各评估维度 A/B/C/D 的聚合公式由取最大值（Math.max）修正为与正式 MYP 成绩单 PDF 一致的四舍五入均值（Math.round(avg)）；为 detail_siswa、assessment 与 assessment_grades 查询全面接入 fetchAllRows 分页；将学年、目标班级及全校均值严格限定在 MYP 学部（is_myp = true）；补全 Community Project 的第 0 学期（学年）评估读取；按离校日期（resign_date <= year.end_date）在对应学年排名及全校均值中隐藏已退学学生并完整保留其往年成绩记录；避免无成绩样本拉低班级均分；修正前三名领奖台并列徽章与高亮判定；在统计标签页补全「本班 vs 全校」学科维度对比及自动刷新；并新增教职工与管理员权限拦截。"
        },
        {
          "id": "Memperbaiki luapan teks komentar dan tabrakan dengan footer pada cetak PDF rapor siswa MYP /data/topic-new (buildStudentReportPDF di src/app/data/topic-new/lib/pdfGenerators.js): menyelaraskan tinggi sel komentar tabel ringkasan dan halaman detail mapel agar akurat dengan jarak baris 5 mm (minCellHeight eksplisit + teks sel kosong agar autoTable tidak memotong di tengah komentar), menerapkan rowPageBreak: 'avoid', menaikkan margin bawah tabel dari 15 mm menjadi mb (24 mm), mengubah paginasi tabel ringkasan dari patokan tetap 5 mapel menjadi dinamis berbasis estimasi tinggi komentar (maksimal 5 mapel/halaman), memecah komentar ekstrem menjadi potongan multi-sel per halaman, menyamakan aturan margin/break pada Grade Mentor Comments, Detail Mapel Core/Non-Core, Community Project, dan ALD, serta menjaga drawFooter() idempoten per halaman.",
          "en": "Fixed long teacher/mentor comment overflow and footer overlap in the /data/topic-new MYP Student Report PDF (buildStudentReportPDF in src/app/data/topic-new/lib/pdfGenerators.js): pre-measured comment chunks using 5 mm line spacing with explicit minCellHeight (passing empty cell content to prevent autoTable mid-row splits and double-height clipping), enforced rowPageBreak: 'avoid', raised table bottom margins from 15 mm to mb (24 mm) across summary, Core/Non-Core detail, Boundaries, ALD, and Community Project tables, replaced fixed 5-subjects-per-page summary chunking with dynamic height-aware chunking (up to 5 subjects/page), added per-line page-break guards on Grade Mentor Comments, and made drawFooter() idempotent per page.",
          "zh": "修复 /data/topic-new 打印 MYP 学生成绩单 PDF 时长评语溢出并压到页脚的排版缺陷（src/app/data/topic-new/lib/pdfGenerators.js 中的 buildStudentReportPDF）：按实际 5 mm 行距预计算评语切片并显式设置 minCellHeight（同时置空单元格文本以防 autoTable 按默认行高切分行内并重复渲染），启用 rowPageBreak: 'avoid' 并将汇总表、单科明细、Boundaries、ALD 及 Community Project 表格的下边距统一提高至 mb（24 mm），将汇总页固定的每页 5 科改为按评语高度动态分页（每页最多 5 科），为班主任评语逐行补全分页保护与短行左对齐，并让 drawFooter() 在每页仅绘制一次。"
        },
        {
          "id": "Memperbaiki karakter Mandarin (CJK) dan tanda nada Pinyin pada halaman Teacher's Comment di PDF rapor PYP (/data/pyp via renderPypTeacherCommentPage di pypPdfGenerator.js) yang sebelumnya hancur karena dicetak dengan font bawaan Helvetica (WinAnsi): menambahkan deteksi needsUnicodeCanvas serta dukungan rata kanan-kiri (justified) dan paginasi multi-halaman pada renderer kanvas resolusi tinggi drawUnicodeLineEntriesToPdf/renderUnicodeTextToPdf serta sanitasi kutipan lengkung pada jalur teks Latin.",
          "en": "Fixed garbled Chinese (CJK) characters and Pinyin tone marks on the Teacher's Comment page of the PYP Report PDF (/data/pyp via renderPypTeacherCommentPage in pypPdfGenerator.js) caused by jsPDF's WinAnsi-only Helvetica font: added needsUnicodeCanvas detection, justified alignment, and multi-page pagination to the high-DPI canvas renderer (drawUnicodeLineEntriesToPdf/renderUnicodeTextToPdf), plus smart-quote sanitization and page-break guards on the standard Latin path.",
          "zh": "修复 /data/pyp 导出 PYP 成绩单 PDF 时 Teacher's Comment 页面汉字（CJK）及拼音声调乱码重叠的问题（pypPdfGenerator.js 中的 renderPypTeacherCommentPage）：因原实现直接调用仅支持 WinAnsi 字符集的 Helvetica 字体导致非拉丁字符受损；现新增 needsUnicodeCanvas 检测并在高清画布渲染器（drawUnicodeLineEntriesToPdf / renderUnicodeTextToPdf）中支持两端对齐与跨页分页防溢出，同时为纯拉丁文本路径补全弯引号清洗与跨页保护。"
        },
        {
          "id": "Memperbaiki sinkronisasi 'Learning process' Unit Planner dengan Weekly Planner serta bug editor pada /data/topic-new (page.jsx, UnitPlannerDocumentEditor.jsx, useAiHelp.js, & pdfGenerators.js): menjadikan data live topic_weekly_plan sebagai sumber utama di layar editor maupun cetak PDF, menghentikan penyimpanan snapshot basi ke kolom topic_learning_process (termasuk guard race condition saat berpindah unit), membuka otomatis panel Activities yang berisi teks pada Weekly Planner, memperbaiki tiga tombol AI Suggest di editor ('AI Suggest Questions' inquiryQuestion serta penetapan aiHelpType pada requestAiHelp & requestAiHelpAtl agar tidak menimpa Judul Unit), menghentikan penyalinan karakter pertama Task Specific Description ke Assessment Instructions, serta mereset criteria/strands/rubrics/TSC saat berganti Tahun/Kelas/Mapel pada mode buat unit baru.",
          "en": "Fixed MYP Unit Planner 'Learning process' synchronization with Weekly Planner and editor bugs in /data/topic-new (page.jsx, UnitPlannerDocumentEditor.jsx, useAiHelp.js, & pdfGenerators.js): prioritized live topic_weekly_plan rows in both UnitPlannerDocumentEditor and generateUnitPlannerPDF, stripped topic_learning_process from topic saves to stop locking stale snapshots (with a topic_id race-condition guard in handleTopicOpen), auto-expanded Weekly Planner Activities accordions when content exists, fixed all three inline AI Suggest buttons ('inquiry_question' typo plus missing setAiHelpType in requestAiHelp/requestAiHelpAtl), stopped Task Specific Description from copying its first character into Assessment Instructions, and cleared stale criteria/strands/rubrics/TSC when switching Year/Class/Subject in Add Mode.",
          "zh": "修复 /data/topic-new 中 MYP 单元规划（Unit Planner）「Learning process」与 Weekly Planner 不同步问题及编辑器缺陷（page.jsx、UnitPlannerDocumentEditor.jsx、useAiHelp.js 与 pdfGenerators.js）：将实时 topic_weekly_plan 数据设为编辑器与 PDF 导出的首选数据源，禁止在保存单元时向 topic_learning_process 写入过时快照（并在 handleTopicOpen 中加入 topic_id 竞态保护），在 Weekly Planner 中自动展开已有内容的 Activities 折叠栏，修复单元规划内三个 AI 建议按钮（inquiryQuestion 拼写错误及 requestAiHelp/requestAiHelpAtl 未设置 aiHelpType 导致覆盖单元标题的问题），阻止 Task Specific Description 输入首字时误覆盖 Assessment Instructions，并在新建单元切换学年/班级/学科时同步重置 criteria、strands、rubrics 与 TSC 状态。"
        },
        {
          "id": "Mengembalikan UI pengaturan Ikon Mata Pelajaran (upload, pratinjau, ganti, dan hapus ikon) serta field Urutan Cetak Raport, Batas Nilai Kustom, dan Community Project di modal Tambah/Edit /data/subject (src/app/data/subject/page.jsx), sekaligus memperbaiki sejumlah bug pada halaman yang sama: menyaring siswa keluar dari dropdown Guru Koordinator dan menerapkan paginasi chunked fetchAllRows (>1.000 baris) pada query user/strands/rubrics, menampilkan seluruh pesan error validasi form, memperbaiki bug angka 0 dianggap kosong pada rubrik Band 0, mencegah duplikasi rubrik serta mengganti loop insert rubrik menjadi batch upsert/insert pada Salin Kriteria, mereset mapel sumber saat membuka modal kriteria lain, serta memperbaiki overflow horizontal tabel dan warna kolom nomor urut.",
          "en": "Restored the Subject Icon uploader/preview/remove controls plus Print Order, Custom Grade Boundaries, and Community Project fields in the Add/Edit modal on /data/subject (src/app/data/subject/page.jsx), and fixed multiple page bugs: excluded students from the Coordinator Teacher dropdown and added chunked fetchAllRows pagination (>1,000 rows) for users/strands/rubrics, surfaced all inline validation errors (including 6 ascending custom grade boundaries), fixed falsy-0 handling on rubric min/max scores, prevented duplicate rubrics and replaced inner-loop inserts with single batch inserts in Copy Criteria, reset stale copySourceSubjectId when switching subjects, and fixed table horizontal overflow and index column styling.",
          "zh": "在 /data/subject 的新建/编辑学科弹窗中恢复学科图标（上传、预览、更换与删除）控件及打印排序、自定义分数段和 Community Project 选项（src/app/data/subject/page.jsx），并一并修复页面多项缺陷：在教研组长下拉框中排除学生账号并为人员、Strand 与 Rubric 查询接入分片 fetchAllRows 分页（突破 1,000 行上限）；补全所有表单校验提示；修复 Band 0 评分中数字 0 被误判为空的问题；在复制评分标准时防止已有 Strand 产生重复 Rubric 并将内层循环写入改为单次批量写入；切换学科时自动重置复制源选择；以及修复表格横向溢出与序号列样式失效。"
        },
        {
          "id": "Memperbaiki pemotongan baris komentar (orphan line) pada blok Attendance & Grade Mentor Comments di cetak PDF rapor MYP (buildStudentReportPDF di src/app/data/topic-new/lib/pdfGenerators.js) dengan strategi Keep-Together + Smart Compact: menghitung terlebih dahulu total tinggi blok (Attendance + seluruh baris komentar) sebelum mencetak, merapatkan jarak secara adaptif apabila hanya kurang 1–2 baris agar tetap muat utuh di halaman yang sama, atau memindahkan seluruh blok Attendance + Grade Mentor Comments secara utuh ke halaman baru jika tetap tidak mencukupi.",
          "en": "Fixed orphan comment lines on the Attendance & Grade Mentor Comments section of the MYP Student Report PDF (buildStudentReportPDF in src/app/data/topic-new/lib/pdfGenerators.js) using a Keep-Together + Smart Compact layout pass: pre-measures Attendance plus all split comment lines before drawing, applies slightly tighter spacing when a 1–2 line overflow occurs so the block fits cleanly on the same page, or moves the entire Attendance + Grade Mentor Comments block together onto a fresh page when it exceeds remaining space.",
          "zh": "修复 MYP 学生成绩单 PDF 中 Attendance 与 Grade Mentor Comments 区块末尾孤行（orphan line）溢出到下一页的问题（src/app/data/topic-new/lib/pdfGenerators.js 中的 buildStudentReportPDF）：在绘制前预先测量考勤徽章与全部评语行高，若仅超出 1–2 行则自动启用紧凑间距使整块内容留在当前页，若仍不足则将 Attendance 与班主任评语整块移至新页展示。"
        },
        {
          "id": "Memperbaiki error Postgres 23502, 23514, dan 23505 pada tabel attendance_notification_log: menyimpan migrasi constraint (migrations/fix-attendance-notification-log-constraints.sql & DATABASE_SCHEMA.md) agar success menerima NULL serta notif_type mendukung absent dan duty:*, mengubah /api/duty/notify agar mencatat & mengecek deduplikasi dengan notif_type unik per duty (duty:<key>) melalui upsert sehingga tidak terjadi bentrok multi-duty maupun pengiriman ulang tiap 10 menit, menambahkan logging error upsert di /api/attendance/notify, serta menyaring log duty:* dan menambahkan label status 'absent' di /data/attendance-settings.",
          "en": "Fixed Postgres 23502, 23514, and 23505 errors on attendance_notification_log: added constraint migration (migrations/fix-attendance-notification-log-constraints.sql & DATABASE_SCHEMA.md) allowing nullable success and absent/duty:* notif_type values, updated /api/duty/notify to deduplicate and upsert using per-duty notif_type ('duty:<key>') so multiple duties per teacher never collide or resend every 10 minutes, surfaced upsert errors in /api/attendance/notify, and updated /data/attendance-settings log filtering plus the 'absent' badge.",
          "zh": "修复 attendance_notification_log 表的 Postgres 23502、23514 与 23505 约束异常：新增约束迁移文件（migrations/fix-attendance-notification-log-constraints.sql 与 DATABASE_SCHEMA.md）支持 success 可空及 absent/duty:* 类型；调整 /api/duty/notify 按每日唯一 duty:<key> 作为 notif_type 进行去重与 upsert 写入，避免同一教师多班值日冲突并导致每 10 分钟重复发送通知；在 /api/attendance/notify 补全日志写入错误输出，并在 /data/attendance-settings 过滤 duty:* 通知并补全 'absent' 徽章。"
        },
        {
          "id": "Memperbaiki penghitungan absensi rapor MYP (computeAttendanceBadgesFromRows di src/app/data/topic-new/lib/pdfGenerators.js) agar status 'ijin' (Excused) tidak ikut dihitung sebagai Present dan hanya tercatat pada Excused, tersinkron di HTML Preview, PDF satuan, ZIP kelas, dan tab Homeroom Mentor Comments /data/topic-new (sementara 'terlambat'/Late dan 'pulang_cepat' tetap terhitung Present).",
          "en": "Fixed MYP report attendance aggregation (computeAttendanceBadgesFromRows in src/app/data/topic-new/lib/pdfGenerators.js) so 'ijin' (Excused) only increments Excused and is no longer counted toward Present across MYP HTML Preview, single PDF, class ZIP PDF, and the /data/topic-new Homeroom Mentor Comments tab (while 'terlambat'/Late and 'pulang_cepat' continue to count as Present).",
          "zh": "修复 MYP 成绩单考勤统计逻辑（src/app/data/topic-new/lib/pdfGenerators.js 中的 computeAttendanceBadgesFromRows）：请假状态 'ijin'（Excused）仅计入 Excused 而不计入 Present，与每日考勤及 PYP 保持一致，自动同步至 MYP HTML 预览、单人与全班 ZIP PDF 及 /data/topic-new 班主任评语标签页（迟到与早退仍计入 Present）。"
        }
      ]
    }
  },
  {
    "version": "0.6.5",
    "date": "2026-12-04",
    "isLatest": false,
    "summary": {
      "id": "Penyempurnaan modul Checklist Vendor (/data/vendor-checklist & API terkait), optimasi performa Persetujuan Kehadiran & Action Cards (/data/attendance-approvals, /api/attendance/excuses, & /dashboard/teacher), rilis Conversion Report SD (0–100) PDF/ZIP & Excel per mapel, serta pemetaan dinamis pengajar PYP (Homeroom vs Specific Teacher) di /data/pyp-subject & /data/pyp.",
      "en": "Hardened Vendor Checklist (/data/vendor-checklist & APIs), optimized Attendance Approvals & Dashboard Action Cards loading (/data/attendance-approvals, /api/attendance/excuses, & /dashboard/teacher), built PYP Elementary (SD) 0–100 Conversion Report PDF/ZIP & per-subject Excel workbook exporter, and added dynamic PYP subject teacher assignment (Homeroom vs Specific Teacher) in /data/pyp-subject & /data/pyp.",
      "zh": "优化供应商保洁核查模块，提升考勤审批与教师看板性能，上线 PYP 小学部 0–100 换算成绩单 PDF/ZIP 与分学科 Excel 导出功能，并在 /data/pyp-subject 与 /data/pyp 新增 PYP 学科动态任课教师映射（班主任授课 vs 专任教师授课）。"
    },
    "sections": {
      "added": [
        {
          "id": "Menambahkan pilihan satuan 'meter' pada seluruh formulir item /data/fpb (modal buat/edit di fpb/page.jsx, halaman fpb/create/page.jsx, serta halaman revisi fpb/[id]/edit/page.jsx beserta penyelarasan opsi 'lump sum').",
          "en": "Added the 'meter' unit option across all /data/fpb item forms (create/edit modals in fpb/page.jsx, fpb/create/page.jsx, and fpb/[id]/edit/page.jsx along with 'lump sum' alignment).",
          "zh": "在所有 /data/fpb 申购单物品表单（fpb/page.jsx 创建与编辑弹窗、fpb/create/page.jsx 及 fpb/[id]/edit/page.jsx）中新增计量单位「meter」（并统一补充「lump sum」选项）。"
        },
        {
          "id": "Menambahkan mekanisme petugas Reliever & Gantikan Tugas rekan (Opsi A) pada Checklist Vendor Kebersihan (migrations/add-reliever-and-coverage-to-vendor-checklists.sql, /api/public/vendor-checklist, cpanel-vendor-checklist/index.php, serta /data/vendor-checklist): petugas vendor dapat memilih mode Reliever + input nama asli + pilih ruangan/rekan yang digantikan, atau petugas reguler memilih 'Gantikan Tugas Petugas Lain', sementara supervisor melihat badge RELIEVER / Gantikan di Matriks Mingguan, Detail Tugas, Area Lainnya, dan modal Inspeksi tanpa mengubah mekanisme ruangan bersama (+1).",
          "en": "Added vendor Reliever & Task Coverage support (Option A) to the Vendor Cleaning Checklist (migrations/add-reliever-and-coverage-to-vendor-checklists.sql, /api/public/vendor-checklist, cpanel-vendor-checklist/index.php, and /data/vendor-checklist): vendor staff can select Reliever mode (entering their real name and picking any room or colleague to cover), or regular cleaners can cover a colleague's zone, while supervisors see dedicated RELIEVER / Gantikan badges in the Weekly Matrix, Task Detail modal, Area Lainnya tab, and Inspection modal without altering shared-room +1 zone completion.",
          "zh": "在供应商保洁核查模块中新增「替班人员（Reliever）与代班覆盖」功能（migrations/add-reliever-and-coverage-to-vendor-checklists.sql、/api/public/vendor-checklist、cpanel-vendor-checklist/index.php 与 /data/vendor-checklist）：外部替班人员可选择 Reliever 并填写真实姓名后选择任意教室或代班对象，常规保洁员也可代班同事区域，主管可在周报矩阵、任务详情弹窗、其他区域列表及核查弹窗中清晰查看 RELIEVER / 代班徽章，同时保持共用区域 +1 逻辑不变。"
        },
        {
          "id": "Menambahkan fitur pelaporan 'Area / Ruangan Lainnya' tanpa batas jumlah per hari pada Checklist Vendor Kebersihan (migrations/add-custom-area-to-vendor-checklists.sql, /api/public/vendor-checklist, cpanel-vendor-checklist/index.php, serta /data/vendor-checklist): petugas dapat mengetik lokasi bebas di luar daftar master ruangan (mis. koridor, tangga, taman) lengkap dengan foto Before/After & revisi, sedangkan supervisor dapat meninjau melalui Matriks Mingguan (+N Lainnya), modal Detail Tugas, maupun sub-tab khusus 'Area Lainnya'.",
          "en": "Added unlimited daily ad-hoc/custom area reporting ('Area / Ruangan Lainnya') to the Vendor Cleaning Checklist (migrations/add-custom-area-to-vendor-checklists.sql, /api/public/vendor-checklist, cpanel-vendor-checklist/index.php, and /data/vendor-checklist): cleaners can submit Before/After and revision photos for non-master areas (corridors, stairs, gardens, etc.), and supervisors can inspect them in the Weekly Matrix (+N Lainnya badge), Cleaner Day Detail modal, and a dedicated 'Area Lainnya' sub-tab.",
          "zh": "在供应商保洁核查模块中新增无每日数量限制的「其他区域 / 自由区域（Area Lainnya）」上报功能（migrations/add-custom-area-to-vendor-checklists.sql、/api/public/vendor-checklist、cpanel-vendor-checklist/index.php 与 /data/vendor-checklist）：保洁人员可为主数据教室清单外的区域（如走廊、楼梯、花园等）提交清洁前后对比照片与整改照片，主管可在周报矩阵（+N Lainnya 标识）、人员日详情弹窗及专门的「Area Lainnya」页签中进行审核。"
        },
        {
          "id": "Menambahkan kolom Nilai Akhir Semester (S1/S2 skala 1–7, mypGradeUtils.js) di samping kriteria A–D pada tabel Unit Grade Recap dan ekspor Excel (/data/topic-new -> UnitGradeRecap.jsx) beserta popup detail & edit komentar berbahasa Inggris penuh saat sel S1/S2 diklik (menampilkan rincian assessment per unit, skor kriteria rata-rata semester, edit/tambah subject_comment bagi Admin/Curriculum/Principal/guru pengajar mapel, akses baca tab Report/Unit Grade Recap untuk seluruh jabatan yang berizin menu, serta perluasan akses kelas Report untuk Counselor & Pastoral Care).",
          "en": "Added a Semester Final Grade column (S1/S2 1–7 scale via mypGradeUtils.js) alongside Criteria A–D in Unit Grade Recap and Excel export (/data/topic-new -> UnitGradeRecap.jsx) plus an English interactive detail & comment editor popup on clicking S1/S2 cells (showing per-unit breakdowns, semester criteria averages, inline subject_comment editing for Admin/Curriculum/Principal/assigned subject teachers, full Report/Unit Grade Recap visibility across authorized roles, and Counselor/Pastoral Care class access).",
          "zh": "在 /data/topic-new 的 Unit Grade Recap 表格及 Excel 导出中（UnitGradeRecap.jsx & mypGradeUtils.js）各学科 A–D 评分旁新增学期总评成绩列（S1/S2，1–7 分制），支持点击 S1/S2 弹出全英文详情与评语编辑窗口（展示分单元评测明细、学期均分，并允许管理员/课程主任/校长及任课教师直接编辑保存 subject_comment，同时扩展心理辅导与牧顾角色对 Report 班级列表的查看权限）。"
        },
        {
          "id": "Menambahkan pemetaan pengajar mata pelajaran PYP dinamis pada /data/pyp-subject lewat antarmuka 2 pilihan (Homeroom: langsung pilih kelas yang diajar wali kelas; Specific Subject: pilih guru lalu pilih kelasnya, lengkap dengan opsi kolaborasi 'Sertakan Wali Kelas' untuk mapel tim seperti English melalui kolom include_homeroom pada migrations/add-include-homeroom-to-pyp-subject-class.sql & migrations/add-pyp-subject-teacher-mapping.sql) serta membuka akses tab Subject di /data/pyp untuk setiap pengguna yang lolos izin Menu Management (/data/menu_management) dengan pemfilteran kelas & mata pelajaran otomatis sesuai penugasan.",
          "en": "Added dynamic PYP subject teacher assignment in /data/pyp-subject with a unified 2-button flow (Homeroom: select classes taught by homeroom teachers; Specific Subject: pick teacher(s) then select their classes, including an optional collaborative 'Include Homeroom' toggle via pyp_subject_class.include_homeroom in migrations/add-include-homeroom-to-pyp-subject-class.sql & migrations/add-pyp-subject-teacher-mapping.sql), and opened the Subject tab in /data/pyp for all Menu Management-authorized users with automatic class/subject filtering based on their assignments.",
          "zh": "在 /data/pyp-subject 新增基于双按钮统一交互的 PYP 学科动态任课指派（Homeroom：勾选班主任授课班级；Specific Subject：先选专任教师再勾选班级，并支持勾选「协同班主任共同任课」以供英语等协同学科通过 pyp_subject_class.include_homeroom 共享访问权限，附迁移脚本 migrations/add-include-homeroom-to-pyp-subject-class.sql）；同时为所有通过菜单权限访问 /data/pyp 的教师开放 Subject 页签并按任课关系自动过滤。"
        },
        {
          "id": "Menambahkan fitur ekspor Excel Conversion Report SD (pypConversionExcelExporter.js) tepat di sebelah tombol Print pada tab Class di /data/pyp (khusus kelas SD): menghasilkan workbook .xlsx dengan satu worksheet per mata pelajaran konversi (header oranye Subject, tabel NO/Name/Semester 1/Unit 1–3/Nilai Diknas/Semester 2/Unit 4–6/Nilai Diknas, konversi huruf B/D/A/E per unit, serta rumus Excel dinamis Nilai Diknas beserta nilai cache-nya).",
          "en": "Added PYP SD Conversion Excel Workbook export (pypConversionExcelExporter.js) alongside the Print button in /data/pyp Tab Class (SD classes only): generates an .xlsx workbook with one worksheet tab per conversion subject (orange Subject banner, NO/Name/Semester 1/Unit 1–3/Nilai Diknas/Semester 2/Unit 4–6/Nilai Diknas table, unit letter grades B/D/A/E, and live Excel Nilai Diknas formulas with cached numeric results).",
          "zh": "在 /data/pyp 班级（Class）页签 Print 按钮旁新增 PYP 小学部换算 Excel 导出功能（pypConversionExcelExporter.js，仅限小学部班级）：生成按换算学科分工作表的 .xlsx 文件（橙色学科标题栏、NO/Name/Semester 1/Unit 1–3/Nilai Diknas/Semester 2/Unit 4–6/Nilai Diknas 结构、单元字母等级 B/D/A/E 及实时 Excel Nilai Diknas 公式）。"
        },
        {
          "id": "Membangun fitur Conversion Report SD (0–100 / Evaluasi Belajar Akhir Semester) pada /data/pyp (pypConversionPdfGenerator.js) khusus kelas SD (E1–E5): mendukung cetak PDF per siswa dan arsip ZIP batch per kelas melalui modal Print, mengonversi nilai strand PYP dengan rumus ROUND(70 + (mean - 1) × 10), menyertakan kolom NISN di /data/user (migrations/add-nisn-and-conversion-comment.sql), serta menambahkan textbox khusus 'Catatan Wali Kelas — Khusus Conversion Report (Bahasa Indonesia)' pada tab Homeroom Comment.",
          "en": "Built the PYP Elementary (SD) 0–100 Conversion Report ('Evaluasi Belajar Akhir Semester') in /data/pyp (pypConversionPdfGenerator.js) for SD classes (E1–E5): supports per-student PDF and batch class ZIP export inside the Print modal, converts PYP strand averages using ROUND(70 + (mean - 1) × 10), adds NISN field support in /data/user (migrations/add-nisn-and-conversion-comment.sql), and adds an Indonesian 'Catatan Wali Kelas — Khusus Conversion Report' input box in the Homeroom Comment tab.",
          "zh": "在 /data/pyp 中构建 PYP 小学部 0–100 换算成绩单（Evaluasi Belajar Akhir Semester，pypConversionPdfGenerator.js），支持按学生生成 PDF 及按班级批量打包 ZIP，采用 ROUND(70 + (mean - 1) × 10) 公式转换评分，在 /data/user 新增 NISN 字段（migrations/add-nisn-and-conversion-comment.sql），并在 Homeroom Comment 页签中新增印尼语换算成绩单专用班主任评语输入框。"
        },
        {
          "id": "Menambahkan kolom include_in_conversion pada tabel master pyp_subject (beserta migrasi migrations/add-include-in-conversion-to-pyp-subject.sql dan banner setup SQL otomatis) serta kontrol 'Include in Conversion Report (0–100)' dan badge status pada /data/pyp-subject untuk memisahkan mata pelajaran yang masuk ke Conversion Report DIKNAS (mis. menonaktifkan Technology / Kurikulum PAUD).",
          "en": "Added include_in_conversion flag on pyp_subject master table (with migrations/add-include-in-conversion-to-pyp-subject.sql and auto-detected SQL setup banner) plus an 'Include in Conversion Report (0–100)' checkbox and status pill in /data/pyp-subject to distinguish subjects included in the DIKNAS Conversion Report (e.g. excluding Technology and Kurikulum PAUD).",
          "zh": "在 PYP 学科主表 pyp_subject 中新增 include_in_conversion 字段（附迁移脚本 migrations/add-include-in-conversion-to-pyp-subject.sql 及缺列自动提示横幅），并在 /data/pyp-subject 页面新增「Include in Conversion Report (0–100)」复选框与状态标签，用于区分是否纳入 0–100 换算成绩单（如排除 Technology 与 Kurikulum PAUD）。"
        }
      ],
      "changed": [
        {
          "id": "Merombak format PDF Conversion Report SD (/data/pyp -> pypConversionPdfGenerator.js) menjadi format ringkas 1 halaman 'Primary School Report' yang selaras dengan desain rapor DIKNAS MYP: mendukung cetak per semester secara adaptif (Semester 1 menampilkan kolom PYP Level penuh Beginning–Exceeding + Conversion 70–100 tanpa status kenaikan; Semester 2 menampilkan Semester 1 | Semester 2 | Final Grade beserta seksi Academic Status), dilengkapi watermark logo CCS, tanda tangan Parent, Homeroom Teacher, serta PYP Principal dan stempel.",
          "en": "Redesigned the PYP SD Conversion Report PDF (/data/pyp -> pypConversionPdfGenerator.js) into a clean 1-page 'Primary School Report' matching the CCS MYP DIKNAS layout: supports per-semester adaptive printing (Semester 1 displays Semester 1 Progression with full PYP Level words Beginning–Exceeding and Conversion 70–100 without promotion status; Semester 2 displays Semester 1 | Semester 2 | Final Grade plus Academic Status confirmation), CCS watermark, and signature blocks for Parent, Homeroom Teacher, and PYP Principal with stamp.",
          "zh": "全面改版小学部换算成绩单 PDF（/data/pyp -> pypConversionPdfGenerator.js），采用与中学部 DIKNAS 成绩单一致的单页「Primary School Report」版式：按学期自适应分栏（第一学期展示 PYP 等级全称 Beginning–Exceeding 与 70–100 换算分且不显示升级状态；第二学期展示第一学期、第二学期与总评对比及 Academic Status 升级确认），并包含 CCS 水印及家长、班主任与 PYP 校长签章。"
        },
        {
          "id": "Membuka akses penuh setara Principal pada halaman /data/pyp bagi role dengan flag is_curriculum (seperti PYP Vice Principal & Vice Principal Curriculum): dapat mengelola Master Templates, seluruh kelas & mapel pada Class Units/POI, Subject Assessment, Homeroom Comment, serta Print Rapor.",
          "en": "Granted Principal-equivalent full access on /data/pyp to roles with the is_curriculum flag (such as PYP Vice Principal and Vice Principal Curriculum), enabling full access to Master Templates, all classes & subjects in Class Units/POI, Subject Assessment, Homeroom Comment, and Report Card printing.",
          "zh": "为拥有 is_curriculum 权限标记的角色（如 PYP Vice Principal 与 Vice Principal Curriculum）开放 /data/pyp 页面与校长同等的完整管理权限，包括模板管理、全校所有班级及学科的单元规划、学科评分、班主任评语与成绩单打印。"
        },
        {
          "id": "Menghapus baris ringkasan 'AVERAGE' serta lencana 'IB Grade' otomatis pada tabel nilai assessment siswa di tab Subject Comment (/data/topic-new) agar tidak membingungkan guru sambil menunggu penetapan kebijakan metode perhitungan akhir (mis. best-fit vs rata-rata).",
          "en": "Removed the 'AVERAGE' summary row and auto-calculated 'IB Grade' badge from the student assessment grades table in the Subject Comment tab (/data/topic-new) to avoid teacher confusion pending final school policy on aggregation methods.",
          "zh": "移除 /data/topic-new 中 Subject Comment 页签学生评测表格顶部的「IB Grade」徽章与底部的「AVERAGE」汇总行，避免在学校最终确定评分汇总方式前给教师造成困惑。"
        },
        {
          "id": "Menyederhanakan alur & pengurutan ruangan di aplikasi checklist vendor (cpanel-vendor-checklist/index.php & /api/public/vendor-checklist): mengelompokkan dropdown & chip ruangan berdasarkan prioritas status (Perlu Revisi → Belum Upload → Sudah Upload) dengan header grup bercetak tebal beserta jumlahnya, mewajibkan Reliever memilih petugas yang digantikan terlebih dahulu sebelum ruangan terbuka, serta menghapus kotak pencarian duplikat dan opsi '+ Tambah Area' ganda di dalam dropdown.",
          "en": "Refined the vendor cleaner checklist flow & room sorting (cpanel-vendor-checklist/index.php & /api/public/vendor-checklist): grouped the room dropdown and chips by status priority (Perlu Revisi -> Belum Upload -> Sudah Upload) under bold headers with counts, required Relievers to select which colleague they are covering before room selection unlocks, and removed the redundant search box and duplicate custom-area dropdown option.",
          "zh": "优化了供应商保洁核查页面流程与房间排序（cpanel-vendor-checklist/index.php 与 /api/public/vendor-checklist）：按状态优先级（需整改 Perlu Revisi → 未上传 Belum Upload → 已上传 Sudah Upload）将房间下拉框及快捷按钮分组排序并加粗显示数量，强制替班人员（Reliever）先选择被替班保洁员后再展开房间列表，并移除多余的搜索框与重复的下拉选项。"
        },
        {
          "id": "Menjadikan halaman /data/vendor-checklist dan komponen Modal (src/components/ui/modal.jsx) responsif penuh untuk layar mobile: tombol aksi toolbar 2x2, kontrol minggu ringkas, tampilan kartu 7-hari yang dapat ditekan untuk Matriks Mingguan, tampilan kartu untuk sub-tab Area Lainnya dan Komplain Pelapor, serta kartu bertumpuk dan tombol aksi responsif pada modal Detail Tugas, Inspeksi, dan Atur Petugas Ruangan.",
          "en": "Made /data/vendor-checklist and the shared Modal component (src/components/ui/modal.jsx) fully mobile-friendly: 2x2 mobile toolbar layout, compact week switcher, tappable 7-day cleaner cards for the Weekly Matrix, stacked mobile cards for Area Lainnya and Facility Complaints, plus mobile card lists and full-width action buttons inside the Task Detail, Inspection, and Room Assignment modals.",
          "zh": "全面优化 /data/vendor-checklist 与通用弹窗组件（src/components/ui/modal.jsx）的移动端适配：顶部工具栏采用 2x2 网格、紧凑周次切换栏、周报矩阵转为可点击的 7 天卡片视图、「Area Lainnya」与设施报修列表支持移动端卡片视图，并在任务详情、核查与房间分配弹窗中增加移动端堆叠卡片与自适应操作按钮。"
        },
        {
          "id": "Menyederhanakan tab Homeroom Comment pada /data/pyp serta PDF Conversion Report SD (pypConversionPdfGenerator.js): menghapus kotak input khusus komentar Bahasa Indonesia (conversion_comment_text) dan menyatukannya menggunakan satu kolom Homeroom Comment berbahasa Inggris (mentor_comment.comment_text) untuk IB PYP Report Card maupun Conversion Report SD (0–100).",
          "en": "Simplified the /data/pyp Homeroom Comment tab and SD Conversion Report PDF generator (pypConversionPdfGenerator.js) by removing the separate Indonesian comment box (conversion_comment_text) and printing the standard English Homeroom Comment (mentor_comment.comment_text) directly in both the IB Report Card and the SD Conversion Report.",
          "zh": "简化 /data/pyp 的 Homeroom Comment 页签及小学部换算成绩单 PDF 生成器（pypConversionPdfGenerator.js）：移除单独的印尼语评语框（conversion_comment_text），统一在 IB 成绩单与 0–100 换算成绩单中使用标准的英文班主任评语（mentor_comment.comment_text）。"
        },
        {
          "id": "Menyeragamkan tipografi ke font global Geist (menghapus override inline Helvetica Neue / SF Pro Display serta penggunaan font-mono dan label ala terminal [MYP PORTAL], // NO ... di /data/topic-new, UnitGradeRecap.jsx, dan GoogleClassroomConnector.jsx) serta menerapkan desain warm monochrome minimalist-ui secara menyeluruh pada tab Community Project (CommunityProjectTab.jsx: menyatukan header, kartu filter datar, tabel nilai bersih, teks Bahasa Inggris, dan menghapus tombol Simpan duplikat di bagian bawah), tab Report (mode switcher terintegrasi & tombol CTA monokrom), serta Unit Grade Recap (mengganti aksen ungu/indigo dan lencana pill-bulat dengan palet pastel netral).",
          "en": "Unified typography across /data/topic-new, UnitGradeRecap.jsx, and GoogleClassroomConnector.jsx to global Geist sans-serif (removing broken inline Helvetica Neue / SF Pro Display fontFamily overrides, prose font-mono classes, and terminal-style brackets/comments like [MYP PORTAL] or // NO ...), and applied warm monochrome minimalist-ui styling across Community Project (CommunityProjectTab.jsx: unified header, flat filter card, clean grading table, English empty states, and removed duplicate bottom Save button), Report tab (integrated header mode switcher and monochrome CTAs), and Unit Grade Recap (replaced purple/indigo highlights and circular pills with theme pastel badges and crisp cards).",
          "zh": "统一 /data/topic-new、UnitGradeRecap.jsx 与 GoogleClassroomConnector.jsx 的字体为全局 Geist 无衬线字体（移除残缺的内联 Helvetica Neue / SF Pro Display 字体覆盖、常规文本中的 font-mono 以及 [MYP PORTAL] / // NO ... 等终端风标签），并为 Community Project（CommunityProjectTab.jsx：统一页眉、扁平筛选卡片、清晰表格、英文状态提示并移除底部重复保存按钮）、Report 页签（集成模式切换器与极简黑白主按钮）和 Unit Grade Recap（用主题柔和色徽章和扁平卡片替换紫靛色调与圆形胶囊徽章）全面应用极简单色 minimalist-ui 设计语言。"
        },
        {
          "id": "Mengoptimasi action cards dasbor (/dashboard/teacher via GlobalActionCards.jsx) serta parameter query ringan /api/attendance/excuses (actionable_only=true & include_scans=false): Card Approval Kehadiran kini hanya mengambil item berstatus pending/approved_1 tanpa log scan, Card Isu Absensi melewati lookup scan, Card FPB memfilter status pending langsung di query Supabase, dan lookup role/user digabung menjadi satu kali fetch.",
          "en": "Optimized dashboard action cards (/dashboard/teacher via GlobalActionCards.jsx) alongside lightweight /api/attendance/excuses query parameters (actionable_only=true & include_scans=false): Attendance Approvals card now fetches only pending/approved_1 items without scan logs, Attendance Issues card skips unused scan lookups, FPB Pending card filters status='pending' directly in Supabase, and duplicate user/role queries were consolidated into a single shared fetch.",
          "zh": "优化看板行动卡片（/dashboard/teacher 中的 GlobalActionCards.jsx）并为 /api/attendance/excuses 新增轻量查询参数（actionable_only=true 与 include_scans=false）：考勤审批卡片仅拉取待处理记录且不加载打卡流水，考勤异常卡片跳过多余的打卡查询，FPB 待审批卡片直接在数据库层筛选 status='pending'，并将重复的用户/角色查询合并为单次请求。"
        },
        {
          "id": "Mengoptimasi /api/attendance/excuses (GET) dengan menerapkan fetchAllRows agar aman dari batas 1.000 baris Supabase dan mengganti loop N+1 query tabel attendances menjadi batch query berjeda (.or() per 25 pasangan user-tanggal); sekaligus menghapus fetch unitExcuses ganda yang tidak terpakai pada /data/attendance-approvals sehingga waktu muat daftar approval jauh lebih cepat.",
          "en": "Optimized /api/attendance/excuses (GET) by adding fetchAllRows pagination (eliminating Supabase's 1,000-row cap) and replacing the per-row N+1 attendances scan query loop with batched 25-pair .or() queries; also removed the redundant unused unitExcuses fetch in /data/attendance-approvals to significantly speed up page load.",
          "zh": "优化 /api/attendance/excuses (GET)：引入 fetchAllRows 分页以避免 Supabase 1,000 行截断限制，并将逐条触发的 N+1 考勤打卡查询替换为按 25 组用户-日期分批的 .or() 批量查询；同时移除 /data/attendance-approvals 中未使用的冗余 unitExcuses 请求，大幅提升页面加载速度。"
        },
        {
          "id": "Menerapkan chunked range pagination (fetchAllRows) pada /data/vendor-checklist, /api/vendor-checklist/assignments, dan /api/vendor-checklist/facility-reports (tanpa batasan tetap ?limit=200) sehingga seluruh data ruangan, pemetaan cleaner, checklist mingguan, dan laporan keluhan fasilitas selalu terbaca utuh tanpa terpotong limit 1.000 baris Supabase.",
          "en": "Applied chunked range pagination (fetchAllRows) across /data/vendor-checklist, /api/vendor-checklist/assignments, and /api/vendor-checklist/facility-reports (removing the hardcoded ?limit=200 cutoff) so rooms, cleaner mappings, weekly checklists, and facility complaint reports load completely without Supabase 1,000-row truncation.",
          "zh": "在 /data/vendor-checklist、/api/vendor-checklist/assignments 与 /api/vendor-checklist/facility-reports 中全面应用 fetchAllRows 分批拉取（并移除硬编码的 ?limit=200 限制），确保教室、保洁映射、每周核查及设施报修记录完整加载。"
        },
        {
          "id": "Menghapus tombol pintasan duplikat 'Atur Sekarang' pada banner peringatan ruangan belum terjadwal di /data/vendor-checklist dan mengarahkannya ke satu tombol terpusat 'Atur Petugas Ruangan' di bilah toolbar atas.",
          "en": "Removed the duplicate 'Atur Sekarang' shortcut button from the unassigned-rooms alert banner on /data/vendor-checklist, directing admins to the single centralized 'Atur Petugas Ruangan' button in the top toolbar.",
          "zh": "移除 /data/vendor-checklist 未分配教室提醒横幅中的重复快捷按钮「Atur Sekarang」，统一引导至顶部工具栏的单一操作按钮「Atur Petugas Ruangan」。"
        }
      ],
      "fixed": [
        {
          "id": "Memperbaiki tampilan Semester Final Grade (1–7) pada Unit Grade Recap (/data/topic-new -> UnitGradeRecap.jsx & mypGradeUtils.js) agar hanya menampilkan nilai akhir jika seluruh kriteria yang terdaftar pada mata pelajaran tersebut di tabel criteria sudah terisi (misalnya A–D untuk Bahasa Jawa/Core, A–C untuk Bible Study, atau A–B untuk Civics), serta menampilkan status 'Incomplete' beserta daftar kriteria yang belum terisi pada popup detail tanpa mengubah rumus perhitungan maupun konversi DIKNAS di PDF rapor.",
          "en": "Fixed Semester Final Grade (1–7) display in Unit Grade Recap (/data/topic-new -> UnitGradeRecap.jsx & mypGradeUtils.js) so final grades appear only after all criteria configured for that subject in the criteria table are populated (e.g., A–D for Bahasa Jawa/Core subjects, A–C for Bible Study, A–B for Civics), and added a clear 'Incomplete' status listing missing criteria in the detail popup without altering existing calculation formulas or PDF DIKNAS conversion.",
          "zh": "修复 Unit Grade Recap（/data/topic-new -> UnitGradeRecap.jsx 与 mypGradeUtils.js）的学期总评成绩（1–7）显示规则：现需该学科在 criteria 表中配置的所有评价维度均已打分（如常规/Bahasa Jawa 需 A–D、Bible Study 需 A–C、Civics 需 A–B）才会生成总评，否则保持空白并在详情弹窗标注未齐维度与原因，且完全保留原有计算公式及 PDF 成绩单 DIKNAS 换算逻辑。"
        },
        {
          "id": "Memperbaiki fitur Suggestion(s) to move forward pada Nursery Learning Progression (/data/pyp & pypPdfGenerator.js) agar tersimpan dan tercetak terpisah per Term 1–4 (menambahkan kolom term pada tabel nursery_student_suggestion melalui migrations/add-term-to-nursery-student-suggestion.sql dengan seluruh data lama otomatis menjadi Term 1, tab Term 1–4 di modal input, serta filter ketat sesuai Term pilihan saat Print tanpa mengambil teks dari Term 1 ke Term berikutnya).",
          "en": "Fixed Nursery Learning Progression 'Suggestion(s) to move forward' (/data/pyp & pypPdfGenerator.js) to store and print separate suggestions per Term 1–4 (added term column via migrations/add-term-to-nursery-student-suggestion.sql defaulting existing records to Term 1, added Term 1–4 selector tabs in the modal, and strictly filtered PDF generation by selected Term so Term 2–4 never fall back to Term 1).",
          "zh": "修复幼儿园成长记录（Nursery Learning Progression，/data/pyp 与 pypPdfGenerator.js）的「Suggestion(s) to move forward」评语逻辑，改为按 Term 1–4 分别保存和打印（通过 migrations/add-term-to-nursery-student-suggestion.sql 为 nursery_student_suggestion 新增 term 字段并将历史数据保留为 Term 1，在录入弹窗新增 Term 1–4 切换页签，PDF 导出时严格按所选 Term 查询且不回退读取 Term 1）。"
        },
        {
          "id": "Memperbaiki pembacaan data Excused pada PDF rapor semester PYP (pypPdfGenerator.js) agar mengambil nilai mentor_comment.excused secara langsung tanpa menjumlahkannya dengan kolom sick.",
          "en": "Fixed Excused attendance count in the PYP semester report PDF (pypPdfGenerator.js) to read mentor_comment.excused directly instead of adding sick days into Excused.",
          "zh": "修复 PYP 学期成绩单 PDF（pypPdfGenerator.js）的 Excused 出勤读取逻辑，改为直接显示 mentor_comment.excused 数值，不再与 sick 病假次数相加。"
        },
        {
          "id": "Menghapus seluruh data dummy dan fallback diam-diam pada generator PDF rapor semester PYP (pypPdfGenerator.js) dan rapor konversi SD (pypConversionPdfGenerator.js): nilai ATL, Unit of Inquiry, dan Subject Strand yang belum dinilai kini dibiarkan kosong alih-alih otomatis tercetak 'Achieving', absensi yang belum terisi dibiarkan 0 (menghapus dummy 1/92/0/8), menghapus siswa dummy 'Timothy Lauda', menghapus fallback ke tabel topic MYP maupun tahun ajaran '2025/2026' dan nama kepala sekolah 'Christin Anggraeni', menambahkan pagination fetchAllRows pada pyp_unit_assessment & pyp_atl_assessment agar aman dari limit 1.000 baris Supabase, serta membaca user_tanggal_lahir untuk tanggal lahir siswa pada PYP Health Report.",
          "en": "Removed all dummy data and silent fallbacks from the PYP semester report PDF (pypPdfGenerator.js) and SD conversion report PDF (pypConversionPdfGenerator.js): unassessed ATL, Unit of Inquiry, and Subject Strand ratings now stay genuinely blank instead of silently defaulting to 'Achieving', missing attendance defaults cleanly to 0 (removing 1/92/0/8 dummy values), removed the 'Timothy Lauda' dummy student, MYP topic fallback, and hardcoded '2025/2026' / 'Christin Anggraeni' placeholders, added fetchAllRows pagination on pyp_unit_assessment and pyp_atl_assessment to bypass Supabase's 1,000-row limit, and added user_tanggal_lahir support for student DOB on the PYP Health Report.",
          "zh": "清除 PYP 学期成绩单 PDF（pypPdfGenerator.js）与小学部换算成绩单 PDF（pypConversionPdfGenerator.js）中的全部模拟数据与静默回退逻辑：未评分的 ATL、探索单元与学科维度现保持空白而非默认显示「Achieving」，未录入考勤默认显示为 0（移除 1/92/0/8 模拟值），移除「Timothy Lauda」虚拟学生、MYP topic 回退及硬编码的「2025/2026」/「Christin Anggraeni」占位符，为 pyp_unit_assessment 与 pyp_atl_assessment 引入 fetchAllRows 分页拉取以避免 Supabase 1,000 行截断，并在 PYP 健康报告中补充读取 user_tanggal_lahir 作为出生日期。"
        },
        {
          "id": "Memperbaiki hak akses portal PYP (/data/pyp) agar role Principal (is_principal = true) dapat membuka seluruh tab aktif (Master Templates, Class, Subject, dan Homeroom Comment) beserta daftar seluruh kelas PYP, bukan hanya tab Master Templates saja.",
          "en": "Fixed PYP Portal (/data/pyp) tab access permissions so Principals (is_principal = true) can view all active tabs (Master Templates, Class, Subject, and Homeroom Comment) along with all PYP classes instead of being restricted to Master Templates.",
          "zh": "修复 PYP 门户（/data/pyp）的标签页权限限制：确保校长角色（is_principal = true）可以完整访问所有有效标签页（Master Templates、Class、Subject 与 Homeroom Comment）及所有 PYP 班级，而不再仅限于 Master Templates。"
        }
      ],
      "removed": [
        {
          "id": "Menghapus tab 'Subject Comment' yang tidak terpakai pada /data/pyp karena tidak ditampilkan di PDF rapor manapun (halaman Teacher's Comment mengambil data dari Homeroom Comment / mentor_comment).",
          "en": "Removed the unused 'Subject Comment' tab from /data/pyp since pyp_subject_comment was not rendered in any PDF report card (Teacher's Comment reads from Homeroom Comment / mentor_comment).",
          "zh": "移除 /data/pyp 中未使用的「Subject Comment」标签页，因为 pyp_subject_comment 并未在任何 PDF 成绩单中渲染（Teacher's Comment 使用的是 Homeroom Comment / mentor_comment 数据）。"
        }
      ]
    }
  },
  {
    "version": "0.6.4",
    "date": "2026-11-24",
    "isLatest": false,
    "summary": {
      "id": "Menghapus pesan salinan monitoring admin pada notifikasi cron jadwal tugas guru (/api/duty/notify), menyempurnakan kontrol & pagination di /data/attendance-settings, serta merombak kurikulum strand PYP (/data/pyp-subject, /data/pyp, dan generator PDF) menggunakan tabel mapping ketat per kelas pyp_subject_strand_class tanpa fallback.",
      "en": "Removed automatic admin monitoring CC messages from scheduled duty notifications (/api/duty/notify), upgraded controls and pagination on /data/attendance-settings, and refactored PYP subject strands (/data/pyp-subject, /data/pyp, and PDF generator) to use strict per-class strand assignments via pyp_subject_strand_class with zero fallback.",
      "zh": "移除值日提醒定时任务（/api/duty/notify）的管理员抄送监控消息，升级 /data/attendance-settings 控件与分页机制，并重构 PYP 学科维度管理（/data/pyp-subject、/data/pyp 及 PDF 生成器），通过 pyp_subject_strand_class 实现严格按班级分配维度与学期（无回退机制）。"
    },
    "sections": {
      "changed": [
        {
          "id": "Menghapus blok CC monitoring otomatis ke hans@ccs.sch.id ([Cron Monitoring Copy for Hans]) di endpoint cron /api/duty/notify sehingga pesan Google Chat pengingat Devotion, Door Greeter, Break Duty, dan Lunch Duty hanya dikirim langsung ke petugas yang dijadwalkan (kecuali mode tes ?test=true / ?test_email=).",
          "en": "Removed the hardcoded CC monitoring copy to hans@ccs.sch.id ([Cron Monitoring Copy for Hans]) in the /api/duty/notify cron endpoint so Google Chat reminders for Devotion, Door Greeter, Break Duty, and Lunch Duty are delivered solely to the assigned staff members (while preserving ?test=true / ?test_email= testing mode).",
          "zh": "移除定时接口 /api/duty/notify 中向 hans@ccs.sch.id 发送「[Cron Monitoring Copy for Hans]」抄送监控消息的逻辑，确保晨祷、迎宾、课间及午餐值日提醒仅发送给对应值班人员（保留 ?test=true / ?test_email= 测试模式）。"
        },
        {
          "id": "Menyempurnakan tab Hari Khusus & Kalender Libur pada /data/attendance-settings serta API /api/attendance/special-day-rules, /api/attendance/report, dan /api/attendance/notify: mengubah tombol pill 'Hari Kerja / Bukan Hari Kerja (Libur)' dan 'Jam Kerja Standar / Bebas Jam' di form tambah dan modal edit menjadi segmented radio control yang jelas, mengurutkan tabel Hari Khusus secara DESC (terbaru di atas) dilengkapi filter lingkup dan pagination 20 baris/halaman (termasuk Kalender Libur), serta menambahkan mekanisme chunked range pagination (fetchAllRows) agar aman dari batas 1.000 baris Supabase.",
          "en": "Upgraded the Special Day Rules and Holidays tabs on /data/attendance-settings along with /api/attendance/special-day-rules, /api/attendance/report, and /api/attendance/notify: replaced ambiguous single pill buttons ('Hari Kerja / Bukan Hari Kerja (Libur)' and 'Jam Kerja Standar / Bebas Jam') in both create and edit forms with explicit segmented radio controls, switched Special Day Rules sorting to DESC (newest first) with scope filtering and 20-row pagination (also applied to Holidays), and added chunked range pagination (fetchAllRows) to bypass Supabase's 1,000-row limit.",
          "zh": "优化 /data/attendance-settings 的特殊日期规则与假期日历页签以及 /api/attendance/special-day-rules、/api/attendance/report 与 /api/attendance/notify 接口：将新增和编辑弹窗中易被误认为静态徽章的「工作日/休息日」和「标准工时/弹性工时」切换按钮改为清晰的双选项分段单选控件，将特殊日期列表改为按日期与 ID 倒序排列并补充范围筛选与每页 20 条分页（同步支持假期日历分页），同时引入 fetchAllRows 分批拉取机制以绕过 Supabase 单次 1,000 行上限。"
        },
        {
          "id": "Merombak manajemen strand PYP (/data/pyp-subject, /data/pyp, dan pypPdfGenerator.js) ke arsitektur Master + Junction per kelas (pyp_subject_strand + tabel baru pyp_subject_strand_class) tanpa fallback serta menghubungkan penilaian strand per Unit secara relasional ke pyp_unit (unit_id FK + unit_number) pada pyp_strand_assessment: Tab Subject hanya menampilkan Unit yang sudah dibuat pada Tab Class untuk kelas dan semester aktif (memblokir penilaian bila Unit belum dibuat), menampilkan pratinjau ∑ Sem Average, serta menghitung rata-rata nilai antar unit (Beginning=1 s.d. Exceeding=4, N/A diabaikan) secara otomatis saat cetak rapor PDF.",
          "en": "Refactored PYP subject strand management (/data/pyp-subject, /data/pyp, and pypPdfGenerator.js) to a strict Master + Per-Class Junction architecture (pyp_subject_strand + pyp_subject_strand_class) with zero fallback and relationally linked per-unit strand grading to Tab Class units (unit_id FK to pyp_unit + unit_number) on pyp_strand_assessment: Tab Subject now dynamically derives its grading units strictly from pyp_unit rows configured in Tab Class for the active class & semester (preventing grading if no unit exists yet), provides a live ∑ Sem Average view, and automatically averages assessed unit ratings (Beginning=1..Exceeding=4, ignoring N/A) on PDF report cards.",
          "zh": "将 PYP 学科维度管理（/data/pyp-subject、/data/pyp 与 pypPdfGenerator.js）重构为严格按班级分配的主表+关联表架构（pyp_subject_strand + pyp_subject_strand_class，无回退机制），并将按单元评分关联至 pyp_unit（新增 unit_id 外键与 unit_number）：Subject 页签仅显示 Class 页签中对应班级与学期已创建的单元（若尚未建单元则提示先创建），提供 ∑ 学期均值视图，并在导出 PDF 成绩单时自动计算各单元均值（忽略 N/A）。"
        }
      ]
    }
  },
  {
    "version": "0.6.3",
    "date": "2026-11-20",
    "isLatest": false,
    "summary": {
      "id": "Penambahan modul voting Teachers & Staff Recognition / Staff Awards (/data/staff-awards) berdesain Minimalist Editorial UI dengan alur Card Wizard 1–10 berbahasa Inggris penuh, autocomplete pegawai aktif non-vendor, penguncian 1 user 1 vote permanen, panel Admin monitor partisipasi & hasil pemenang lengkap dengan ekspor laporan ExcelJS 3-sheet; serta penyelarasan RESULT box ekspor Word dan perbaikan persistensi kriteria MYP Objectives di /data/topic-new.",
      "en": "Added the Teachers & Staff Recognition / Staff Awards voting module (/data/staff-awards) in a Minimalist Editorial UI with a 1–10 Card Wizard flow in full English, non-vendor active staff autocomplete, strict 1-user-1-vote locking, and an Admin-only participation tracker, results dashboard, and 3-sheet styled ExcelJS executive report; alongside aligned RESULT score box Word export and fixed MYP Objectives criteria persistence in /data/topic-new.",
      "zh": "在 School Events 菜单下新增采用 Minimalist Editorial UI 与全英文 1–10 Card Wizard 向导式交互的教职工表彰投票模块（/data/staff-awards），支持在职非外包教职工自动补全、一人一票永久锁定、仅限管理员的参与追踪面板及三表式 ExcelJS 统计报告导出；同时优化 /data/topic-new 的 Word 成绩框导出并修复 MYP Objectives 评价标准保存问题。"
    },
    "sections": {
      "added": [
        {
          "id": "Mekanisme approval berjenjang 2 tahap pada modul Sewa Lapangan (/data/court-rental): Admin dapat menetapkan User Approver 1 (Finance — verifikasi dana masuk) dan User Approver 2 (Markom — persetujuan final) beserta penerima CC pada modal Approval & Notifikasi; sistem otomatis meneruskan notifikasi Email & Google Chat dari Finance ke Markom setelah Tahap 1 disetujui, serta baru mengubah status menjadi Approved final dan mengirim email konfirmasi resmi ke pendaftar setelah kedua approver menyetujui.",
          "en": "Added 2-stage sequential approval workflow to Sport Hall Court Rental (/data/court-rental): Admins can assign Approver 1 (Finance — payment verification) and Approver 2 (Markom — final confirmation) plus CC notification recipients inside the Approval & Notifikasi modal; Step 1 approval notifies Step 2 via Email & Google Chat, and final reservation approval plus the renter's official confirmation email are triggered only after both approvers approve.",
          "zh": "在场地租赁管理模块（/data/court-rental）新增两级顺签审批机制：管理员可在「Approval & Notifikasi」弹窗中指定第 1 审批人（Finance 财务确认到账）和第 2 审批人（Markom 终审）及抄送通知人员；第 1 级审批通过后自动向第 2 级发送邮件与 Google Chat 提醒，双方均批准后才转为最终 Approved 并向预约人发送官方确认邮件。"
        },
        {
          "id": "Modul voting Teachers & Staff Recognition / Staff Awards (/data/staff-awards & API /api/staff-awards) di bawah grup menu School Events dengan desain Minimalist Editorial UI (monokrom hangat, pastel lembut, ikon SVG teknis kustom) dan alur Card Wizard 1–10 (indikator merah silang × untuk kategori belum dipilih, hijau centang ✓ untuk yang sudah dipilih, serta tombol Submit Nominations + modal konfirmasi langsung di kartu ke-10) berbahasa Inggris penuh: mendukung autocomplete seluruh guru dan staf operasional aktif non-vendor, pelarangan memilih diri sendiri, pembatasan 1 rekan maksimal 1 kategori, penguncian permanen 1 user 1 vote, serta panel khusus Admin (role.is_admin = true) lengkap dengan ekspor laporan ExcelJS terformat (Executive Summary, Category Breakdown, dan Unit & Staff Turnout).",
          "en": "Teachers & Staff Recognition / Staff Awards voting module (/data/staff-awards & /api/staff-awards API) under the School Events menu group styled with Minimalist Editorial UI (warm monochrome palette, muted pastel accents, bespoke technical SVG icons) and an interactive 1–10 Card Wizard (red × unvoted / green ✓ voted step badges and Submit Nominations + confirmation modal directly on card 10) entirely in English: features active non-vendor teacher/staff autocomplete, self-nomination block, single-category uniqueness per colleague, strict 1-user-1-vote lock, and an Admin-only (role.is_admin = true) participation tracker, category standings, event/category manager, and styled 3-sheet ExcelJS report export (Executive Summary, Category Breakdown, Unit & Staff Turnout).",
          "zh": "在 School Events 父菜单下新增基于 Minimalist Editorial UI（暖调单色与低饱和粉彩色块、定制线框 SVG 图标）的教职工表彰投票模块（/data/staff-awards 与 /api/staff-awards），采用全英文 1–10 分步 Card Wizard（未选类别显示红色叉号 ×、已选显示绿色对勾 ✓，并在第 10 张卡片直接提供 Submit Nominations 按钮与确认弹窗）：集成在职非外包教职工自动补全、禁止自荐、单人不可跨类重复提名与严格一人一票锁定，并面向管理员（role.is_admin = true）提供未投票名单追踪、分类得票排行、活动类别管理以及 3 工作表排版精美的 ExcelJS 报告导出。"
        }
      ],
      "changed": [
        {
          "id": "Penyempurnaan indikator visual benefit paket Price List - 2 (Tanpa AC) pada portal pemesanan publik cPanel/Hostinger (cpanel-sewa-lapangan/index.php): mempertahankan tata letak daftar benefit yang bersih dan minimalis, namun secara cerdas mengganti tanda centang hijau menjadi tanda silang merah (fa-times text-red-500) khusus pada poin 'Tanpa penggunaan AC' ('Without Air Conditioning' / '无空调使用'), sehingga pengguna secara intuitif dan instan memahami bahwa fasilitas AC tidak termasuk tanpa memerlukan ornamen visual yang berlebihan.",
          "en": "Refined the visual benefit indicator for Price List - 2 (No AC) on the cPanel/Hostinger public court rental booking portal (cpanel-sewa-lapangan/index.php): retained the clean minimalist benefit layout while replacing the green checkmark with an intuitive red X mark (fa-times text-red-500) specifically for 'Without Air Conditioning' ('Tanpa penggunaan AC' / '无空调使用'), making the exclusion immediately understood without visual clutter.",
          "zh": "优化 cPanel/Hostinger 公共场地预约页面（cpanel-sewa-lapangan/index.php）中价格表 - 2（无空调）的权益标识：保持干净简约的原版排版，精准将「无空调使用」（Tanpa penggunaan AC / Without Air Conditioning）项的绿色对勾替换为直观醒目的红色叉号（fa-times text-red-500），使预约用户无需过多繁琐装饰即可一目了然确认该套餐不含空调。"
        }
      ],
      "fixed": [
        {
          "id": "Menerapkan filter pintar siswa nonaktif/keluar (is_active = false / resign_date) tanpa menghapus riwayat detail_siswa pada modul penilaian MYP (/data/assessment_grading/[id], rekap unit UnitGradeRecap, /data/topic-new tab Report Card, Subject/Mentor Comments, inline grading modal, serta generator PDF rapor & rekap nilai): siswa keluar yang belum memiliki nilai otomatis disembunyikan dari daftar input nilai, template Excel, dan statistik kelas, namun tetap tampil lengkap berlabel 'Withdrawn' apabila sudah memiliki nilai/komentar historis (serta dilengkapi 1 toggle 'Show withdrawn' untuk mengecek atau membersihkan nilai yang sempat terlanjur terinput).",
          "en": "Implemented smart filtering for withdrawn/inactive students (is_active = false / resign_date) without removing historical detail_siswa records across MYP grading and reporting (/data/assessment_grading/[id], UnitGradeRecap, /data/topic-new Report Card, Subject/Mentor Comments, inline grading modal, and PDF report/gradebook generators): ungraded withdrawn students are automatically excluded from active grading tables, Excel templates, report cards, and denominators while graded/past-year archives remain intact with a 'Withdrawn' badge and a single 'Show withdrawn' toggle on grading and unit recap views.",
          "zh": "在 MYP 评分与成绩报告模块（/data/assessment_grading/[id]、UnitGradeRecap 单元汇总、/data/topic-new 成绩单/评语/快捷评分弹窗及 PDF 导出生成器）中上线离校/停用学生（is_active = false / resign_date）智能过滤机制（保留全部 detail_siswa 历史关联记录）：自动在当前未录入成绩的评分表、Excel 模板、班级成绩单及分母统计中隐藏已退学学生，同时完整保留既往学年归档与已存成绩/评语记录并标注「Withdrawn」徽章，在评分与汇总页提供单一「Show withdrawn」切换开关以便核查清理误录数据。"
        },
        {
          "id": "Memperbaiki visibilitas dan pengelolaan Temporary Exit Request di /data/attendance-form agar pengaju dapat melihat daftar pengajuan miliknya sendiri: merender seksi khusus 'Temporary Exit Request(s) This Month' dari state submittedList lengkap dengan jam keluar–kembali, durasi, kategori, keterangan, lampiran, progres approver, serta aksi Edit/Hapus selama berstatus pending; memperbaiki batas akhir query excuses menggunakan monthEnd(ym) penuh (tidak terpotong tanggal kemarin sehingga pengajuan hari ini dan tanggal mendatang tampil), mencegah overwrite fallback excuseMap oleh temporary_exit, menyimpan keterangan detail temporary_exit pada API POST, dan mendukung pembaruan tanggal/jam/keterangan/lampiran melalui PUT /api/attendance/excuses/[id].",
          "en": "Fixed visibility and self-service management of Temporary Exit Requests on /data/attendance-form so submitters can view their own submissions: added a dedicated 'Temporary Exit Request(s) This Month' section displaying exit/return times, duration, category, notes, attachment, approver progress, and Edit/Delete actions while pending; extended the excuses query range to the full monthEnd(ym) so today's and future-dated requests are not hidden behind yesterday's report cutoff; isolated temporary_exit from overwriting anomaly date-fallback keys in excuseMap; and preserved optional description details plus full edit support on POST/PUT /api/attendance/excuses.",
          "zh": "修复 /data/attendance-form 页面申请人无法查看自己提交的 Temporary Exit（临时外出申请）的问题：在页面新增「Temporary Exit Request(s) This Month」专属列表（展示外出与返回时间、时长、类别、备注、附件、审批进度以及 pending 状态下的编辑/删除操作），修正请假查询截止日期为当月最后一天（monthEnd）以正常显示当天及未来日期申请，避免 temporary_exit 覆盖异常打卡日期回退映射，并完善 POST/PUT /api/attendance/excuses 接口对补充说明与编辑字段的保存支持。"
        },
        {
          "id": "Memperketat pemisahan hak akses (Segregation of Duties) pada alur approval 2 tahap Sewa Lapangan (/data/court-rental & API approve/reject): menghapus bypass override Admin pada tombol aksi sehingga pada Tahap 1 hanya user Approver 1 (Finance) yang melihat dan dapat menekan tombol 'Approve 1 (Finance)' serta 'Reject' (sementara Approver 2 / Admin lain melihat badge kunci 'Wait Finance'), dan pada Tahap 2 hanya user Approver 2 (Markom) yang dapat melakukan persetujuan final.",
          "en": "Enforced strict Segregation of Duties on the 2-stage Court Rental approval workflow (/data/court-rental & approve/reject APIs): removed the Admin override bypass on stage action buttons so during Step 1 only the designated Approver 1 (Finance) sees and can trigger 'Approve 1 (Finance)' and 'Reject' (while Approver 2 / other Admins see the locked 'Wait Finance' badge), and during Step 2 only Approver 2 (Markom) can grant final approval.",
          "zh": "严格规范场地租赁两级审批的职责分离权限（/data/court-rental 及审批/驳回接口）：移除管理员越权代审开关，使第 1 阶段仅指定的第 1 审批人（Finance 财务）可见并操作「Approve 1 (Finance)」及驳回按钮（第 2 审批人及其他管理员仅显示锁定标签「Wait Finance」），第 2 阶段仅第 2 审批人（Markom）可执行终审。"
        },
        {
          "id": "Memperbaiki kendala pemilihan MYP Objectives (kriteria penilaian A/B/C/D) yang tidak tersimpan pada editor Unit Planner (/data/topic-new): mengoreksi guard condition pada fungsi penyimpanan (saveNewTopic & updateExistingTopic) agar tetap membuat dan memperbarui entri tabel assessment serta assessment_criteria meskipun judul Task (assessment_nama) belum diisi manual oleh guru, memberikan fallback nama otomatis berbasis judul unit (maksimal 100 karakter sesuai batasan schema Postgres), dan memastikan kriteria yang telah dipilih langsung dimuat kembali secara konsisten saat dokumen dibuka.",
          "en": "Fixed MYP Objectives criterion selection (Criteria A/B/C/D) failing to persist in the Unit Planner document editor (/data/topic-new): adjusted the save guard condition in saveNewTopic and updateExistingTopic so assessment records and junction table assessment_criteria are reliably created and updated even when the Task title input is left blank, added an automatic fallback assessment title constrained to 100 characters to prevent PostgreSQL schema truncation errors, and ensured selected criteria immediately reload upon reopening the unit plan.",
          "zh": "修复单元备课文档编辑器（/data/topic-new）中 MYP Objectives 评价标准（Criterion A/B/C/D）无法保存的问题：修正 saveNewTopic 与 updateExistingTopic 的保存条件，使教师在未手动输入 Task 标题时仍可正常创建及更新 assessment 记录与 assessment_criteria 关联表，提供限制在 100 字符以内的单元默认标题回退机制以避免 PostgreSQL 长度超限错误，并确保重新打开文档时所选标准能够正确加载展示。"
        },
        {
          "id": "Memperbaiki tampilan kotak nilai (RESULT box) pada API ekspor Word Assessment (/api/assessment-docx) di modul /data/topic-new (tab Planning): mengganti placeholder teks kurung siku '[                    ]' dengan aset gambar kotak rounded rectangle resmi beresolusi tinggi (public/images/assessment-result-box.png, border 2px solid hitam, radius 12px) yang dilengkapi mekanisme fallback tabel bordered, sehingga tampilan kotak nilai pada dokumen Word identik dengan pratinjau dan cetakan PDF.",
          "en": "Fixed the RESULT score box rendering in Assessment Word export API (/api/assessment-docx) under the /data/topic-new module (Planning tab): replaced bracket text placeholder '[                    ]' with an official high-resolution rounded rectangle asset (public/images/assessment-result-box.png, 2px solid black border, 12px radius) and bordered table fallback, ensuring Word documents match the PDF layout exactly.",
          "zh": "修复 /data/topic-new 模块（规划标签页）考核表 Word 导出接口（/api/assessment-docx）中的成绩框（RESULT box）显示：将方括号文本占位符 '[                    ]' 替换为官方高分辨率圆角矩形素材（public/images/assessment-result-box.png，2px 纯黑边框，12px 圆角）并配以表格边框回退机制，确保 Word 导出版与 PDF 版式完全一致。"
        }
      ]
    }
  },
  {
    "version": "0.6.2",
    "date": "2026-11-13",
    "isLatest": false,
    "summary": {
      "id": "Penghapusan penuh database SQLite lokal pada portal Sewa Lapangan (cpanel-sewa-lapangan/index.php) sehingga 100% terhubung langsung ke Supabase, perancangan modul konfigurasi master sesi jam bermain (Court Time Slots) dengan toggle aktif/nonaktif di admin dan integrasi dinamis ke formulir publik, pengamanan konsol admin legacy, pratinjau PDF & auto-retry bukti transfer, perbaikan pemuatan Subject Criteria & TSC pada /data/topic-new beserta validasi MYP Year, serta penambahan modul rekrutmen Agility Check terpisah (halaman PHP Hostinger, Bank Soal & Kunci Jawaban HR, PDF HR) dan dokumentasi skema Psikotest & Agility Check di DATABASE_SCHEMA.md.",
      "en": "Complete removal of local SQLite from Court Rental portal with 100% direct Supabase integration, dedicated Court Time Slots operational manager with live active/inactive toggles in admin and dynamic public form loading, legacy admin console removal, robust PDF proof preview with auto-retry, fixed Subject Criteria & TSC loading in /data/topic-new with explicit MYP Year selection warnings, plus a standalone Agility Check recruitment module (Hostinger PHP portal, HR Question & Answer Key bank, HR PDF report) and Recruitment Assessment schema documentation in DATABASE_SCHEMA.md.",
      "zh": "彻底移除场地租赁系统中的本地 SQLite 数据库并 100% 直连 Supabase，新增球场营业时段主数据管理（Court Time Slots）支持后台实时启停切换及公共预约表单动态加载，移除旧版管理台，支持 PDF 凭证预览与自动重试机制，修复 /data/topic-new 的 Subject Criteria 与 TSC 加载问题并完善 MYP 学年提醒，同时新增独立的 Agility Check 招聘测评模块（Hostinger PHP 门户、HR 题库与答案配置、HR 评估 PDF 报告）并补充 DATABASE_SCHEMA.md 中的心理测试与敏捷力测评表结构文档。"
    },
    "sections": {
      "added": [
        {
          "id": "Mekanisme dan modul konfigurasi master sesi jam operasional sewa lapangan (Court Time Slots) melalui endpoint CRUD terpadu (/api/court-rental/slots) dan tabel Supabase court_time_slots (dengan fallback aman ke default slots jika tabel belum dibuat), mendukung pembedaan jam operasional hari biasa (Weekday: Senin–Jumat mulai 16:00) dan akhir pekan (Weekend: Sabtu–Minggu sejak 06:00).",
          "en": "Dedicated master court operational time slots mechanism via unified CRUD API (/api/court-rental/slots) and Supabase table court_time_slots (with graceful fallback to default slots), supporting distinct hours for Weekdays (Mon-Fri from 16:00) and Weekends (Sat-Sun from 06:00).",
          "zh": "通过统一 CRUD 接口（/api/court-rental/slots）和 Supabase 表 court_time_slots 构建球场营业时段主数据机制（附带无表平滑回退），支持平日（周一至周五 16:00 起）与周末（周六至周日 06:00 起）差异化营业时段。"
        },
        {
          "id": "Tab 3 'Sesi Jam Sewa' pada antarmuka admin /data/court-rental yang memungkinkan pengelola mengaktifkan/menonaktifkan (toggle switch) sesi bermain secara instan, menambah sesi jam baru melalui modal formulir, menghapus sesi, dan memfilter berdasarkan kategori hari (Semua Hari, Weekday, Weekend).",
          "en": "Tab 3 'Sesi Jam Sewa' in /data/court-rental admin page enabling managers to toggle sessions active/inactive instantly, register new time slots via modal dialog, delete slots, and filter by day type (All, Weekday, Weekend).",
          "zh": "在 /data/court-rental 后台新增 Tab 3「Sesi Jam Sewa（时段配置）」，管理员可一键启停时段、弹窗新增营业时段、删除时段并按平日/周末分类筛选。"
        },
        {
          "id": "Mekanisme penguncian otomatis jadwal kontrak rutin klub mitra (Recurring Routine Block) berdasarkan PKS Mahameru Basketball Club (MOU No: 013/MARCOMCCS/XII/2025): setiap hari Senin (19:00 - 21:00 WIB yang memblokir slot 18:00 - 20:00 & 20:00 - 22:00) serta setiap Sabtu & Minggu (14:00 - 16:00 WIB) otomatis berstatus terpesan/terblokir di portal publik, dilengkapi kartu informasi kontrak rutin pada tab Agenda Sekolah di admin /data/court-rental.",
          "en": "Automated recurring routine schedule blocking for partner club contracts based on Mahameru Basketball Club agreement (MOU No: 013/MARCOMCCS/XII/2025): every Monday (19:00 - 21:00 WIB blocking 18:00 - 20:00 & 20:00 - 22:00) and every Saturday & Sunday (14:00 - 16:00 WIB) automatically marked as reserved/blocked on the public portal, accompanied by an agreement overview card in /data/court-rental.",
          "zh": "上线合作俱乐部常规长期合约时段自动封锁机制（基于 Mahameru 篮球俱乐部 MOU 协议 013/MARCOMCCS/XII/2025）：每周一（19:00 - 21:00 占用 18:00 - 20:00 与 20:00 - 22:00 晚间时段）及每周六、周日（14:00 - 16:00）在公共门户自动锁定为已占用状态，并在管理后台新增常规合约卡片展示。"
        },
        {
          "id": "Endpoint pencarian kode booking langsung ke Supabase (?booking_code= pada /api/public/court-rental) sehingga fitur Cek Status Booking di portal publik menampilkan status real-time (Pending, Approved, Rejected) beserta catatan petugas langsung dari Supabase.",
          "en": "Direct Supabase booking code lookup endpoint (?booking_code= on /api/public/court-rental) so the public Check Booking Status feature displays real-time status (Pending, Approved, Rejected) and staff notes directly from Supabase.",
          "zh": "在 /api/public/court-rental 新增直连 Supabase 的预约代码查询端点（?booking_code=），使公共门户的预约状态查询实时显示 Supabase 中的最新审批状态及管理员备注。"
        },
        {
          "id": "Notifikasi email otomatis ke penyewa saat pengajuan reservasi lapangan baru berhasil diajukan (courtRentalSubmitted) melalui Resend API (sesuai standar arsitektur modul Admission), memuat rincian lengkap kode booking, paket, total biaya, tanggal, sesi jam, serta pengingat pemrosesan kurang dari 1x24 jam.",
          "en": "Automated email notification dispatched to renter upon successful court rental submission (courtRentalSubmitted) via Resend API (aligned with Admission module architecture), containing booking code, package, pricing, schedule, and 24-hour processing time notice.",
          "zh": "上线通过 Resend API 自动向承租人发送预约受理邮件通知（courtRentalSubmitted，对齐招生管理模块规范），详细包含预约代码、套餐、金额、日期时段及 24 小时内完成审核的时效提醒。"
        },
        {
          "id": "Fitur Pengaturan Tim Markom & Notifikasi Pemesanan ('Set Markom & Notifikasi') pada toolbar utama /data/court-rental melalui modal terpadu dan endpoint /api/court-rental/markom: memungkinkan pengelola menugaskan staf penerima notifikasi otomatis melalui Email (Resend) dan bot Google Chat (Workspace DM) saat ada reservasi baru masuk.",
          "en": "Markom & Notification Team setup feature ('Set Markom & Notifikasi') on the main toolbar of /data/court-rental via a unified modal dialog and /api/court-rental/markom endpoint: enabling managers to configure staff recipients for automated Email (Resend) and Google Chat (Workspace DM) bot notifications upon new bookings.",
          "zh": "在 /data/court-rental 主工具栏新增「Set Markom & Notifikasi（配置营销团队与通知）」按钮与模态弹窗，配合 /api/court-rental/markom 接口：支持配置在有新预约产生时自动接收邮件通知（Resend）与 Google Chat 官方机器人私聊推送的员工名单。"
        },
        {
          "id": "Modul Agility Check terpisah mengikuti arsitektur Psikotest: portal PHP publik Hostinger (cpanel-agility-check/) yang memuat soal aktif secara real-time tanpa mengekspos kunci jawaban, penilaian otomatis di server (src/lib/agilityCalculator.js & /api/public/agility-check), halaman Admin /data/agility-check dengan manajemen Bank Soal & Kunci Jawaban (CRUD) serta laporan hasil per dimensi, interpretasi HR, dan ekspor PDF khusus HR/Interviewer, plus migrasi SQL 16 soal resmi (migrations/add-agility-check-tables.sql) dan dokumentasi domain Rekrutmen (Psikotest DISC & Agility Check) di DATABASE_SCHEMA.md.",
          "en": "Standalone Agility Check recruitment assessment module matching the Psikotest architecture: external Hostinger PHP portal (cpanel-agility-check/) loading active questions in real time without exposing answer keys, server-side grading & HR interpretation engine (src/lib/agilityCalculator.js & /api/public/agility-check), /data/agility-check admin dashboard with Question & Answer Key CRUD, per-dimension breakdown, and HR/Interviewer PDF export, plus SQL migration & 16 seeded official questions (migrations/add-agility-check-tables.sql) and Recruitment Assessments documentation in DATABASE_SCHEMA.md.",
          "zh": "新增独立运行的 Agility Check 敏捷力测评模块（沿用心理测试分离架构）：Hostinger PHP 公共答题页（cpanel-agility-check/）实时拉取启用试题且不暴露参考答案，服务端自动评分与 HR 维度解析（src/lib/agilityCalculator.js 与 /api/public/agility-check），/data/agility-check 管理后台支持题库与答案增删改查、维度得分统计及 HR 面试官专属 PDF 导出，配套建表与 16 道初始题库迁移脚本（migrations/add-agility-check-tables.sql）及 DATABASE_SCHEMA.md 文档更新。"
        }
      ],
      "changed": [
        {
          "id": "Menghadirkan kembali pilihan Unit Number (Unit 1–4) dan tampilan Semester otomatis pada editor dokumen Unit Planner (/data/topic-new) yang sebelumnya hilang pasca-migrasi dari wizard, lengkap dengan aturan otomatis sekolah: Unit 1–2 = Semester 1 dan Unit 3–4 = Semester 2; Grade 7 (Unit 1–4) = MYP 1; Grade 8 (Unit 1–2) = MYP 1 & (Unit 3–4) = MYP 3; Grade 9 (Unit 1–2) = MYP 3 & (Unit 3–4) = MYP 5; Grade 10 = MYP 5; serta peringatan langsung apabila Class, Unit Number, atau MYP Year belum dipilih.",
          "en": "Restored Unit Number (Unit 1–4) selection and automatic Semester display in the Unit Planner document editor (/data/topic-new) that were omitted after migrating from the legacy wizard, enforcing school curriculum mapping rules: Unit 1–2 = Semester 1 and Unit 3–4 = Semester 2; Grade 7 (Unit 1–4) = MYP 1; Grade 8 (Unit 1–2) = MYP 1 & (Unit 3–4) = MYP 3; Grade 9 (Unit 1–2) = MYP 3 & (Unit 3–4) = MYP 5; Grade 10 = MYP 5; plus inline warnings whenever Class, Unit Number, or MYP Year is not yet selected.",
          "zh": "在 /data/topic-new 单元计划文档编辑器中恢复从旧版向导迁移时遗漏的单元编号（Unit 1–4）选择与自动学期显示，并严格落实学校映射规则：Unit 1–2 = 第 1 学期、Unit 3–4 = 第 2 学期；7 年级（Unit 1–4）= MYP 1；8 年级（Unit 1–2）= MYP 1、（Unit 3–4）= MYP 3；9 年级（Unit 1–2）= MYP 3、（Unit 3–4）= MYP 5；10 年级 = MYP 5，同时在未选择班级、单元编号或 MYP 学年时显示明确提示。"
        },
        {
          "id": "Integrasi dinamis sesi jam pemesanan publik pada formulir cPanel (cpanel-sewa-lapangan/index.php) dan API publik (/api/public/court-rental): daftar slot yang muncul pada formulir publik kini bersumber langsung secara dinamis dari tabel court_time_slots yang berstatus aktif di Supabase.",
          "en": "Dynamic public booking slot loading in cPanel form (cpanel-sewa-lapangan/index.php) and public API (/api/public/court-rental): available slots on the public form now dynamically fetch directly from active records in Supabase court_time_slots.",
          "zh": "cPanel 公共预约表单（cpanel-sewa-lapangan/index.php）及公共 API（/api/public/court-rental）动态化：表单展示的可选时段改为直接实时读取 Supabase 中处于启用状态的 court_time_slots 数据。"
        },
        {
          "id": "Menghapus seluruh kode dan ketergantungan SQLite (sewa_lapangan.db & folder data/) dari cpanel-sewa-lapangan/index.php dan menyeragamkan arsitekturnya seperti Vendor Checklist: seluruh pembacaan slot jadwal, penyimpanan reservasi baru, dan pengecekan status terhubung 100% ke Supabase melalui API Next.js, sementara Hostinger khusus menyimpan file bukti transfer di folder uploads/.",
          "en": "Removed all SQLite code and dependencies (sewa_lapangan.db & data/ directory) from cpanel-sewa-lapangan/index.php and unified its architecture with Vendor Checklist: all schedule slot lookups, new booking submissions, and status checks connect 100% to Supabase via the Next.js API, while Hostinger strictly stores payment proof files in uploads/.",
          "zh": "从 cpanel-sewa-lapangan/index.php 中彻底移除所有 SQLite 代码与依赖（sewa_lapangan.db 与 data/ 目录），并与保洁巡检系统统一架构：所有时段查询、新预约提交与状态查询 100% 通过 Next.js API 直连 Supabase，Hostinger 仅负责在 uploads/ 目录存储转账凭证文件。"
        },
        {
          "id": "Mengganti kolom input teks bebas Time Slot pada formulir Blackout Dates (/data/court-rental) menjadi dropdown dinamis yang terhubung langsung ke master court_time_slots serta menghapus tombol duplikat 'Approve This Payment' di dalam modal pratinjau bukti transfer sesuai Single Action / Anti-Duplication Button Rule.",
          "en": "Replaced the free-text Time Slot input on the Blackout Dates form (/data/court-rental) with a dynamic dropdown populated from court_time_slots and removed the duplicate 'Approve This Payment' button inside the payment proof preview modal in compliance with the Single Action / Anti-Duplication Button Rule.",
          "zh": "将 /data/court-rental 学校活动封锁日期（Blackout Dates）表单中的时段选择器升级为直连 court_time_slots 主数据的动态下拉菜单，并遵循防按钮冗余规则移除转账凭证预览弹窗内的重复 'Approve This Payment' 按钮。"
        },
        {
          "id": "Menghapus konsol admin legacy (?admin=1) beserta tautan ikon gembok di footer pada cpanel-sewa-lapangan/index.php agar seluruh pengelolaan reservasi dan penutupan jadwal terpusat secara aman di dashboard Next.js (/data/court-rental).",
          "en": "Removed the legacy admin console (?admin=1) and footer lock link in cpanel-sewa-lapangan/index.php so all reservation and blackout management is securely centralized in the Next.js dashboard (/data/court-rental).",
          "zh": "移除 cpanel-sewa-lapangan/index.php 中的旧版内置管理台（?admin=1）及页脚锁形图标链接，将所有场地预约审批与活动封锁管理安全集中于 Next.js 管理后台（/data/court-rental）。"
        },
        {
          "id": "Pembersihan teks deskripsi header pada halaman /data/court-rental untuk menghasilkan tata letak judul yang lebih ringkas, rapi, dan konsisten dengan modul operasional lainnya.",
          "en": "Cleaned up header subtitle description on /data/court-rental page for a more compact, clean header layout consistent with other operational modules.",
          "zh": "精简 /data/court-rental 页面顶部副标题说明文字，使标题区域更加紧凑整洁并与其他运营管理页面风格统一。"
        },
        {
          "id": "Menambahkan banner pemberitahuan estimasi waktu proses verifikasi ('Pesanan Anda akan diproses kurang dari 1x24 jam, harap cek email secara berkala') pada portal publik cpanel-sewa-lapangan/index.php, yang ditampilkan di atas tombol submit formulir, kartu konfirmasi sukses reservasi, dan kartu pelacakan status booking dengan dukungan 3 bahasa (ID, EN, CN).",
          "en": "Added verification processing estimate notice ('Your booking will be processed within 24 hours, please check your email regularly') to the public portal cpanel-sewa-lapangan/index.php, displayed above form submit button, on the booking success confirmation card, and on the status lookup card with trilingual support (ID, EN, CN).",
          "zh": "在 cpanel-sewa-lapangan/index.php 公共门户中新增审核时效提醒（「您的预约将在 24 小时内处理，请定期查收电子邮箱」），在表单提交按钮上方、预约成功确认卡片及状态查询卡片中多语言展示（印尼语、英语、中文）。"
        },
        {
          "id": "Reposisi seksi Cek Status Pemesanan Lapangan pada portal publik (cpanel-sewa-lapangan/index.php) menjadi di paling atas halaman (Section 1) agar memudahkan pelacakan jadwal real-time tanpa perlu menggulir ke bawah, pengalihan otomatis ke puncak halaman (#top) saat selesai submit, serta penambahan keterangan bahwa kode booking juga dapat dilihat pada email yang dikirimkan ke penyewa.",
          "en": "Repositioned the Check Booking Status section on the public portal (cpanel-sewa-lapangan/index.php) to the very top of the page (Section 1) for effortless schedule tracking without scrolling down, automatic scroll to top (#top) upon booking submission, and added clear notice that booking code is also visible in the confirmation email.",
          "zh": "将公共门户（cpanel-sewa-lapangan/index.php）中的「查询预约状态」版块调整至页面最顶部（第一板块），承租人无需向下翻滚即可实时查单；完成预约后自动跳转至页面顶部（#top），并新增提醒预约代码已同步发送至邮箱查收。"
        }
      ],
      "fixed": [
        {
          "id": "Menambahkan resolver fallback year_level IB MYP (src/app/data/topic-new/lib/mypStrandsHelper.js) dan menerapkannya pada fetchStrandsForCriteria, editor dokumen Unit Planner, serta ekspor PDF/Word (pdfGenerators.js) agar unit dengan topic_year = 2 atau 4 (seperti Civics Grade 8) tetap memuat strands & rubrics secara lengkap.",
          "en": "Added an IB MYP year_level fallback resolver (src/app/data/topic-new/lib/mypStrandsHelper.js) and applied it across fetchStrandsForCriteria, the Unit Planner document editor, and PDF/Word exporters (pdfGenerators.js) so units with topic_year = 2 or 4 (e.g. Grade 8 Civics) load strands and rubrics properly.",
          "zh": "新增 IB MYP 学年层级回退解析器（src/app/data/topic-new/lib/mypStrandsHelper.js）并应用于 fetchStrandsForCriteria、单元计划文档编辑器以及 PDF/Word 导出（pdfGenerators.js），确保 topic_year 为 2 或 4 的单元（如 8 年级公民课）正常显示评估标准与量规。"
        },
        {
          "id": "Mencegah infinite re-fetch loop pada UnitPlannerDocumentEditor ketika strands belum tersedia, memastikan pilihan dropdown MYP Year hanya berisi MYP 1, MYP 3, dan MYP 5 (melarang pilihan MYP 2 / 4), serta menampilkan catatan peringatan jika unit lama menyimpan nilai non-1/3/5.",
          "en": "Prevented repeated re-fetch loops in UnitPlannerDocumentEditor when strands are empty, restricted the MYP Year dropdown strictly to MYP 1, MYP 3, and MYP 5 (disallowing MYP 2 / 4), and displayed an inline warning if an existing unit holds a legacy non-1/3/5 value.",
          "zh": "修复 UnitPlannerDocumentEditor 在缺失指标时的重复请求循环，严格限制 MYP 学年下拉选项仅包含 MYP 1、MYP 3、MYP 5（禁止选择 MYP 2 / 4），并在既有单元包含非 1/3/5 旧值时显示提示。"
        },
        {
          "id": "Memperbaiki validasi submit_booking pada Sewa Lapangan agar langsung tervalidasi terhadap tabel court_rentals dan court_blackout_dates di Supabase, serta menghapus otomatis file bukti transfer di Hostinger apabila jadwal ditolak oleh server.",
          "en": "Fixed submit_booking validation in Court Rental to validate directly against the court_rentals and court_blackout_dates tables in Supabase, automatically cleaning up the uploaded proof file on Hostinger if the schedule is rejected by the server.",
          "zh": "修复场地租赁预约提交（submit_booking）校验，直接针对 Supabase 的 court_rentals 与 court_blackout_dates 表进行实时验证，并在服务器拒绝排期时自动清理 Hostinger 上已上传的凭证文件。"
        },
        {
          "id": "Menambahkan dukungan pratinjau dokumen PDF (<iframe>) selain gambar, mekanisme auto-retry 3 kali pada proxy /api/court-rental/[id]/proof, tombol 'Retry / Coba Lagi' di modal pratinjau, serta standardisasi zona waktu WIB (Asia/Jakarta, UTC+7) untuk validasi batas pemesanan minimal H+2.",
          "en": "Added PDF document preview support (<iframe>) alongside images, a 3-attempt auto-retry mechanism in the /api/court-rental/[id]/proof proxy, an interactive 'Retry / Coba Lagi' button in the preview modal, and WIB timezone standardization (Asia/Jakarta, UTC+7) for minimum D+2 booking validation.",
          "zh": "在 /api/court-rental/[id]/proof 代理接口中新增 PDF 凭证内嵌预览（<iframe>）、3 次自动重试机制、弹窗内交互式重试按钮，并统一采用印尼西部时间（Asia/Jakarta, UTC+7）校验提前 2 天（H+2）预约限制。"
        },
        {
          "id": "Memperbaiki tata letak responsif ThemedNavbar (src/components/ThemedNavbar.jsx) dan Sidebar (src/components/sidebar.jsx) pada tampilan mobile/tablet: memindahkan tombol hamburger menu mobile ke dalam slot flex kiri navbar sehingga tidak lagi mengambang menimpa tombol Bug Reporting, menerapkan whitespace-nowrap, serta menyembunyikan teks sekunder di layar sempit agar seluruh kontrol navbar muat rapi satu baris di perangkat apa pun.",
          "en": "Fixed responsive layout in ThemedNavbar (src/components/ThemedNavbar.jsx) and Sidebar (src/components/sidebar.jsx) on mobile/tablet screens: docked the mobile hamburger toggle inside the navbar's left flex slot so it no longer floats over the Bug Reporting button, added whitespace-nowrap, and progressively collapsed secondary labels on narrow viewports so navbar controls stay on a single row across all devices.",
          "zh": "修复移动端/平板端 ThemedNavbar（src/components/ThemedNavbar.jsx）与 Sidebar（src/components/sidebar.jsx）响应式布局：将移动端菜单按钮嵌入顶部导航栏左侧弹性槽位，彻底解决按钮悬浮遮挡 Bug Reporting 按钮的问题，并添加 whitespace-nowrap 及窄屏次级文字隐藏，确保导航栏在各类设备均单行整齐显示。"
        }
      ]
    }
  },
  {
    "version": "0.6.1",
    "date": "2026-11-10",
    "isLatest": false,
    "summary": {
      "id": "Perombakan sistem kebersihan vendor & pelaporan fasilitas (pemisahan Portal QR General Pelapor, penugasan ruangan tetap Many-to-Many per petugas cleaning, serta upload foto Before & After 1 halaman di portal cleaner), ditambah standardisasi bahasa Inggris penuh pada Health Report Card.",
      "en": "Overhaul of the vendor cleaning & facility reporting system (dedicated General QR Reporter Portal, Many-to-Many static room assignments per cleaner, and single-page Before & After photo upload in the cleaner portal), plus full English standardization on Health Report Card.",
      "zh": "全面重构保洁巡检与设施报修系统（独立的通用二维码报修门户、保洁员与教室多对多固定排班分配、保洁端单页同屏上传前后对比照），并全面统一健康报告卡（Health Report Card）英文标准。"
    },
    "sections": {
      "added": [
        {
          "id": "Portal Pelapor Mandiri berbasis PHP di Hostinger dalam folder khusus terpisah (cpanel-report-facility/index.php untuk https://ccs.sch.id/reportfacility) menggunakan 1 QR Code General: mewajibkan upload Foto Kondisi dan Deskripsi Keluhan, serta Nama Pelapor bersifat opsional (bisa anonim).",
          "en": "Standalone PHP Facility Reporter Portal for Hostinger in a dedicated folder (cpanel-report-facility/index.php for https://ccs.sch.id/reportfacility) powered by 1 General QR Code: requires Condition Photo upload and Issue Description, while Reporter Name is optional (supports anonymous reporting).",
          "zh": "基于单一通用二维码的 Hostinger PHP 独立设施报修门户（独立目录 cpanel-report-facility/index.php 对应 https://ccs.sch.id/reportfacility）：必填现场照片与问题描述，报修人姓名为选填（支持匿名报修）。"
        },
        {
          "id": "Pengaturan Petugas Kebersihan langsung per Ruangan (misal: Computer Lab → pilih 1 atau lebih cleaner yang membersihkan) pada tabel /data/vendor-checklist beserta API /api/vendor-checklist/assignments.",
          "en": "Direct per-room Cleaning Staff assignment (e.g., Computer Lab → assign 1 or more cleaners responsible for cleaning the room) on the /data/vendor-checklist table along with the /api/vendor-checklist/assignments API.",
          "zh": "在 /data/vendor-checklist 表格中支持按教室直接分配保洁员（如：Computer Lab → 可指定 1 名或多名负责打扫的保洁员），配套 /api/vendor-checklist/assignments 接口。"
        },
        {
          "id": "Generator & Modal Cetak Stiker QR Code General Pelapor (PDF/PNG) pada halaman /data/vendor-checklist dan /data/room.",
          "en": "General Reporter QR Code Sticker generator & print modal (PDF/PNG) on /data/vendor-checklist and /data/room.",
          "zh": "在 /data/vendor-checklist 与 /data/room 新增通用报修二维码门贴生成器与 PDF/PNG 打印弹窗。"
        }
      ],
      "changed": [
        {
          "id": "Merombak portal web PHP cPanel (cpanel-vendor-checklist/index.php & cpanel-report-facility/index.php) menggunakan desain Utilitarian Editorial Minimalist dilengkapi logo resmi Chung Chung Christian School, header ringkas 'Operational' pada portal cleaner dan 'Report Facility' pada portal pelapor, menghapus badge QR general dan footer yang tidak diperlukan, palet warna Warm Monochrome & Spot Pastels, serta tipografi editorial Instrument Serif & JetBrains Mono.",
          "en": "Redesigned the cPanel PHP web portals (cpanel-vendor-checklist/index.php & cpanel-report-facility/index.php) using a Utilitarian Editorial Minimalist aesthetic featuring the official Chung Chung Christian School logo, concise header text ('Operational' on cleaner portal and 'Report Facility' on reporter portal), removing redundant QR badges and footers, Warm Monochrome & Spot Pastels palette, and Instrument Serif & JetBrains Mono editorial typography.",
          "zh": "采用极简实用主义编辑风格重构 cPanel PHP 门户（cpanel-vendor-checklist/index.php 与 cpanel-report-facility/index.php），配备中中基督学校（CCS）官方校徽、保洁端 'Operational' 与报修端 'Report Facility' 简明顶栏、移除报修端多余的右上角二维码标识与页脚、暖色单色与柔和粉彩配色，以及 Instrument Serif 与 JetBrains Mono 字体排版。"
        },
        {
          "id": "Menyeragamkan seluruh header kolom tabel, label antarmuka, tombol aksi, placeholder, dan pesan status pada halaman Health Report Card (/data/health_report) ke dalam bahasa Inggris resmi (EYE, EAR, DENTAL, BP, RBG, COLOR VISION, NAILS, HAIR, WEIGHT, HEIGHT, TYPE, DATE, CHRONOLOGY, TREATMENT).",
          "en": "Standardized all table column headers, UI labels, action buttons, placeholders, and status messages on the Health Report Card page (/data/health_report) into official English (EYE, EAR, DENTAL, BP, RBG, COLOR VISION, NAILS, HAIR, WEIGHT, HEIGHT, TYPE, DATE, CHRONOLOGY, TREATMENT).",
          "zh": "将健康报告卡页面（/data/health_report）中的所有表格列标题、界面标签、操作按钮、占位提示及状态消息统一规范为英文（EYE、EAR、DENTAL、BP、RBG、COLOR VISION、NAILS、HAIR、WEIGHT、HEIGHT、TYPE、DATE、CHRONOLOGY、TREATMENT）。"
        },
        {
          "id": "Menyeragamkan header tabel Physical Check / Clinical & Physical Check serta teks status pemeriksaan fisik Semester 2 Nursery pada generator PDF rapor PYP dan MYP ke dalam bahasa Inggris.",
          "en": "Standardized Physical Check / Clinical & Physical Check table headers and Nursery Semester 2 physical examination status text in the PYP and MYP PDF report card generators into English.",
          "zh": "将 PYP 与 MYP PDF 成绩单生成器中的体格检查（Physical Check / Clinical & Physical Check）表头及托班第二学期无体格检查提示文本统一为英文。"
        },
        {
          "id": "Menghapus tombol pintasan antar-halaman Master Ruangan pada halaman /data/vendor-checklist (serta pintasan sebaliknya pada /data/room) agar navigasi terpusat melalui menu utama.",
          "en": "Removed the cross-page Room Master shortcut button on /data/vendor-checklist (and the reverse shortcut on /data/room) so navigation remains centralized through the main menu.",
          "zh": "移除 /data/vendor-checklist 页面上的教室主数据跨页快捷按钮（以及 /data/room 上的反向快捷按钮），统一通过主菜单导航。"
        },
        {
          "id": "Menyederhanakan bilah navigasi dan tabel /data/vendor-checklist dengan menghapus 5 tab filter status yang tidak diperlukan (hanya menyisakan tab 'All Rooms'), serta menghapus tombol duplikat 'Atur Petugas Ruangan' di bagian bawah dan tombol '+ Kelola Ruangan' di bawah nama cleaner pada tabel kalender matriks, sehingga pengelolaan penugasan terpusat pada 1 tombol utama 'Atur Petugas Ruangan' di pojok kanan atas berdampingan dengan Role Supervisor dan QR General.",
          "en": "Simplified /data/vendor-checklist navigation and table by removing the 5 redundant status filter tabs (leaving exclusively the 'All Rooms' tab), and removing duplicate 'Atur Petugas Ruangan' buttons from the bottom and the '+ Kelola Ruangan' button under each cleaner's name in the matrix table, centralizing all assignment controls into 1 primary 'Atur Petugas Ruangan' button in the top-right toolbar alongside Role Supervisor and QR General.",
          "zh": "精简 /data/vendor-checklist 导航与表格，移除 5 个冗余状态筛选选项卡仅保留 'All Rooms'，并删除底部重复的'Atur Petugas Ruangan'按钮及日历矩阵表格中保洁员姓名下方的'+ Kelola Ruangan'按钮，使房间排班管理统一收敛至右上角与 Role Supervisor 及 QR General 并列的唯一主按钮。"
        },
        {
          "id": "Mengimplementasikan Tampilan Kalender Mingguan (Weekly Calendar View) sebagai tampilan tunggal di /data/vendor-checklist untuk memantau status pelaporan tugas kebersihan harian seluruh cleaner dalam seminggu penuh, menghapus widget 'Pantauan Pelaporan Hari Ini' serta pilihan mode 'Tabel Harian' dan 'Kartu Foto' demi antarmuka yang bersih dan fokus, serta menyediakan modal terpadu 'Atur Petugas Ruangan' untuk mempermudah pengaturan petugas per ruangan.",
          "en": "Implemented Weekly Calendar View as the sole view on /data/vendor-checklist to monitor cleaner daily cleaning reporting across the entire week, removing the 'Today's Reporting Spotlight' widget and the 'Daily Table' / 'Photo Cards' view switchers for a cleaner interface, and providing a unified 'Atur Petugas Ruangan' modal for easy room assignment management.",
          "zh": "在 /data/vendor-checklist 将周历视图（Weekly Calendar View）作为唯一监控视图，移除'今日报送看板'以及'每日表格'与'照片卡片'切换按钮以精简界面，并提供统一的'Atur Petugas Ruangan'弹窗以全面提升按教室指派保洁员的便捷度。"
        },
        {
          "id": "Menyinkronkan penugasan 95 slot ruangan ke 5 cleaner aktif berakhiran nama 'Triple S' (Davit: 18 ruangan, Risky: 17 ruangan, Darul: 24 ruangan, Fitria: 18 ruangan, Raditya: 18 ruangan) tanpa duplikasi ruangan pada master ruangan.",
          "en": "Synchronized 95 room assignment slots to 5 active cleaners with 'Triple S' suffix (Davit: 18 rooms, Risky: 17 rooms, Darul: 24 rooms, Fitria: 18 rooms, Raditya: 18 rooms) with zero duplication in the room master catalog.",
          "zh": "同步 95 间教室保洁排班至 5 名后缀为 'Triple S' 的在职保洁员（Davit：18 间、Risky：17 间、Darul：24 间、Fitria：18 间、Raditya：18 间），并确保教室主数据无重复记录。"
        },
        {
          "id": "Menghapus tombol duplikat 'Atur Ruangan Cleaner Ini' pada footer modal Detail Tugas di /data/vendor-checklist dan menetapkan aturan baku proyek (Single Action / Anti-Duplication Button Rule) yang melarang adanya lebih dari satu tombol yang mengarah ke modal atau fungsionalitas yang sama pada satu halaman atau sub-modal.",
          "en": "Removed the duplicate 'Atur Ruangan Cleaner Ini' button from the Task Detail modal footer on /data/vendor-checklist and established a project-wide rule (Single Action / Anti-Duplication Button Rule) prohibiting duplicate buttons pointing to the same modal or action across a page or sub-modal.",
          "zh": "移除 /data/vendor-checklist 任务详情弹窗底部的'Atur Ruangan Cleaner Ini'冗余按钮，并在项目规范中确立防按钮冗余规则（Single Action / Anti-Duplication Button Rule），禁止在单页面或子弹窗内存在多个指向相同弹窗或操作的重复按钮。"
        },
        {
          "id": "Menghapus teks sub-judul deskripsi di bawah judul halaman /data/vendor-checklist guna mewujudkan tata letak header yang lebih ringkas, bersih, dan fokus.",
          "en": "Removed the descriptive subtitle under the page title on /data/vendor-checklist for a more concise, uncluttered, and focused header layout.",
          "zh": "移除 /data/vendor-checklist 页面标题下方的描述性副标题文本，使顶栏排版更加紧凑、整洁与专注。"
        },
        {
          "id": "Menghapus pemilih tanggal harian tunggal pada bilah alat atas serta menghapus bilah pencarian ruangan/petugas dan selektor cleaner di /data/vendor-checklist agar navigasi terfokus penuh pada pemilih rentang mingguan kalender (Weekly Calendar View).",
          "en": "Removed the single daily date picker from the top toolbar as well as the search bar and cleaner dropdown selector on /data/vendor-checklist to streamline navigation directly onto the Weekly Calendar View.",
          "zh": "移除 /data/vendor-checklist 顶部工具栏中的单日日期选择器，并移除房间/保洁员搜索框与保洁员筛选下拉框，使日历导航完全聚焦于统一的周历视图（Weekly Calendar View）。"
        }
      ],
      "fixed": [
        {
          "id": "Memperbaiki error 403 Forbidden (Direct access is strictly prohibited) pada portal PHP cPanel (cpanel-report-facility/index.php & cpanel-vendor-checklist/index.php) dengan mendefinisikan konstanta proteksi CCS_VENDOR_LOADED sebelum memuat config.php serta menyelaraskan konstanta API_SECRET_TOKEN dan NEXTJS_API_URL.",
          "en": "Fixed the 403 Forbidden (Direct access is strictly prohibited) error on the cPanel PHP portals (cpanel-report-facility/index.php & cpanel-vendor-checklist/index.php) by defining the CCS_VENDOR_LOADED guard constant before loading config.php and aligning API_SECRET_TOKEN and NEXTJS_API_URL constants.",
          "zh": "修复 cPanel PHP 门户（cpanel-report-facility/index.php 与 cpanel-vendor-checklist/index.php）中的 403 Forbidden（Direct access is strictly prohibited）错误，在加载 config.php 前定义 CCS_VENDOR_LOADED 保护常量并统一 API_SECRET_TOKEN 与 NEXTJS_API_URL 常量。"
        },
        {
          "id": "Menambahkan pratinjau thumbnail foto kondisi keluhan pelapor pada tab 'Komplain Pelapor' di portal cleaner (/checklist/index.php) lengkap dengan modal lightbox interaktif untuk memperbesar foto saat diklik, serta dukungan streaming lintas folder uploads antara portal pelapor dan cleaner.",
          "en": "Added reporter condition photo thumbnail preview on the 'Komplain Pelapor' tab in the cleaner portal (/checklist/index.php) complete with an interactive lightbox modal to enlarge photos upon clicking, along with cross-folder upload streaming support between reporter and cleaner portals.",
          "zh": "在保洁员门户（/checklist/index.php）的'报修投诉'选项卡中新增报修人现场照片微缩图预览，并配备点击即可放大查看全图的交互式灯箱弹窗（Lightbox），同时支持报修端与保洁端跨 uploads 目录的文件流式访问。"
        },
        {
          "id": "Menambahkan proteksi konkurensi (atomic concurrency guard) pada API penyelesaian komplain (resolve_report) untuk mencegah race condition saat 2 cleaner menyelesaikan komplain yang sama secara bersamaan: cleaner kedua tidak akan menimpa data cleaner pertama melainkan menerima notifikasi bahwa laporan telah diselesaikan lebih dulu beserta nama petugas dan jamnya, lalu kartu otomatis diperbarui.",
          "en": "Added atomic concurrency guard to the complaint resolution API (resolve_report) to prevent race conditions when two cleaners resolve the same complaint simultaneously: the second cleaner will not overwrite the first cleaner's submission but will receive a notice stating it was already resolved along with the resolver's name and timestamp, automatically refreshing the card.",
          "zh": "在设施报修处理接口（resolve_report）中加入原子并发控制保护（Atomic Concurrency Guard），防止两名保洁员同时处理同一张报修单发生竞争覆写：后提交的保洁员不会覆盖先提交者的数据，而是会收到提示告知该报修单已由首位保洁员于几点几分完成，并自动刷新移除该卡片。"
        },
        {
          "id": "Memperbaiki kendala foto laporan fasilitas dan foto kebersihan yang terkadang gagal dimuat (broken image placeholder) pada modal inspeksi /data/vendor-checklist akibat latensi atau timeout resolusi DNS hosting sesaat: menambahkan mekanisme auto-retry transparan pada proxy API Next.js serta tombol 'Coba Lagi' interaktif dengan cache-buster di UI.",
          "en": "Fixed intermittent image load failures (broken image placeholder) on /data/vendor-checklist inspection modals caused by transient DNS resolution or network timeouts to the hosting: added transparent auto-retry mechanisms to Next.js photo proxy APIs and an interactive 'Coba Lagi' retry button with cache-busting in the UI.",
          "zh": "修复 /data/vendor-checklist 检查弹窗中因主机 DNS 解析超时或瞬时网络延迟偶发图片无法加载（碎图图标）的问题：在 Next.js 图片代理 API 中增加透明自动重试机制，并在界面增加带防缓存机制的'Coba Lagi'重试按钮。"
        },
        {
          "id": "Memperbaiki tabel Task-Specific Clarification (TSC) yang kosong pada perencana unit MYP (/data/topic-new) dengan memuat kriteria dan strand rubrik secara reaktif saat membuka unit planner (handleTopicOpen), memperbaiki guard dependensi kriteria pada UnitPlannerDocumentEditor, serta menyediakan fallback pemetaan kunci legacy (A_general_*, C_general_*) pada editor dan generator PDF.",
          "en": "Fixed blank Task-Specific Clarification (TSC) rubric tables in the MYP Unit Planner (/data/topic-new) by reactively loading criteria and rubric strands upon opening a unit planner (handleTopicOpen), fixing criteria dependency guards in UnitPlannerDocumentEditor, and adding fallback mapping for legacy clarification keys (A_general_*, C_general_*) in both the document editor and PDF generators.",
          "zh": "修复 MYP 单元备课计划（/data/topic-new）中任务特定细化表（Task-Specific Clarification / TSC）显示空白的问题：在打开备课计划时（handleTopicOpen）同步响应式加载学科准则（Criteria）与阶梯维度（Strands），修复 UnitPlannerDocumentEditor 内部阶梯依赖守卫，并在文档编辑器与 PDF 生成器中增加对旧版通用细化键（A_general_*、C_general_*）的回退映射支持。"
        }
      ]
    }
  },
  {
    "version": "0.6.0",
    "date": "2026-11-07",
    "isLatest": false,
    "summary": {
      "id": "Rilis komprehensif portal checklist kebersihan vendor & pusat penanganan komplain fasilitas ruangan (laci drawer hamburger, 2 tab komplain, upload bukti perbaikan), optimasi logo mobile, serta perombakan alur pendaftaran siswa baru dengan interactive tabbed stepper dan kartu referral mandiri.",
      "en": "Comprehensive release of vendor cleaning checklist & room facility complaint resolution center (slide-over hamburger drawer, 2-tab complaint view, resolution photo proof), mobile logo optimization, and applicant portal overhaul with interactive tabbed stepper and standalone referral step.",
      "zh": "保洁巡检与教室设施报修处理中心全面升级（移动端汉堡抽屉导航、双选项卡报修中心、整改现场双照闭环）、移动端校徽排版优化，并重构新生报名进度追踪交互式步进条与独立推荐人信息卡。"
    },
    "sections": {
      "added": [
        {
          "id": "Pusat Penanganan Komplain Fasilitas khusus pada portal vendor/cleaning (index.php) dengan antarmuka 2 tab terpadu: Tab 1 \"Komplain Aktif\" untuk menindaklanjuti dan menyelesaikan keluhan langsung dengan foto bukti perbaikan, dan Tab 2 \"History Komplain\" untuk melihat arsip keluhan yang telah selesai.",
          "en": "Dedicated Facility Complaint Handling center on vendor/cleaning portal (index.php) featuring a unified 2-tab view: Tab 1 \"Active Complaints\" for resolving issues with photo proof, and Tab 2 \"Complaint History\" for viewing resolved records and side-by-side photos.",
          "zh": "在保洁门户（index.php）新增“设施报修处理中心”专属页面，配备双选项卡：选项卡一“待处理报修”支持直接拍照整改提交；选项卡二“报修历史”归档查看已完成记录及双照对比。"
        },
        {
          "id": "Laci navigasi hamburger (Slide-over drawer) pada portal mobile cPanel untuk navigasi ergonomis antar Scanner, Penanganan Komplain, dan Ganti Peran, dilengkapi live counter badge jumlah komplain aktif.",
          "en": "Slide-over hamburger navigation drawer on cPanel mobile portal allowing seamless switching between Scanner, Complaint Center, and Role Settings, complete with live active complaint counter badge.",
          "zh": "在 cPanel 移动端门户引入侧滑抽屉汉堡菜单，轻松切换扫码、报修处理大厅及角色设置，并带未完成数量高亮角标提醒。"
        },
        {
          "id": "Tab terpadu \"Laporan & Komplain Fasilitas\" pada dashboard supervisor Next.js (/data/vendor-checklist) untuk pemantauan real-time, filter status kendala, preview foto sebelum/sesudah, dan ekspor laporan.",
          "en": "Unified \"Facility Complaints\" tab on Next.js supervisor dashboard (/data/vendor-checklist) for real-time monitoring, issue status filtering, before/after photo inspection, and report exports.",
          "zh": "在 Next.js 主管仪表板（/data/vendor-checklist）新增“设施报修与整改追踪”选项卡，支持实时监控、状态筛选、双照对比查阅及报表导出。"
        },
        {
          "id": "Sistem alur pendaftaran siswa baru berbasis Interactive Tabbed Stepper 6 tahap di status.php: setiap lingkaran tahap dapat diklik untuk berganti tampilan secara instan tanpa reload, navigasi antar tahap yang mulus, dan deteksi URL hash (#step-1 s/d #step-6).",
          "en": "6-stage Interactive Tabbed Stepper for student admissions on status.php: interactive stage anchors allowing instant switching without page reload, smooth navigation, and smart URL hash detection (#step-1 to #step-6).",
          "zh": "新生报名进度追踪页（status.php）全新升级 6 步交互式步进条：各阶段节点均可点击即时切换视图无刷新跳转，配备平滑滚动与 URL hash 智能锚点检测（#step-1 至 #step-6）。"
        },
        {
          "id": "Tahap ke-3 mandiri \"Referral (Opsional)\" pada alur pendaftaran dengan form input nama orang tua & siswa yang merekomendasikan, tombol \"Simpan Referral\", dan \"Lewati Tahap Ini\" yang tetap dapat diakses di setiap tahapan.",
          "en": "Standalone Step 3 \"Referral (Optional)\" in the admission flow with referring parent & student input, \"Save Referral\" button, and \"Skip This Step\" button, persistently accessible across all admission stages.",
          "zh": "独立的第 3 步“推荐人（选填）”信息卡，配备推荐家长与学生姓名输入框、一键“保存推荐人”按钮以及“跳过此步骤”按钮，在录取后仍永久保留可随时补录。"
        },
        {
          "id": "Mekanisme proteksi kunci kamera scanner: jika peran adalah Petugas Kebersihan namun nama belum dipilih, kamera scanner otomatis dinonaktifkan (kamera mati) dan digantikan prompt interaktif untuk memilih nama petugas.",
          "en": "Strict scanner lock protection: if role is Cleaning Staff but no individual name is selected, camera is completely disabled and replaced with an interactive prompt to select staff identity first.",
          "zh": "摄像头权限硬锁定保护机制：若当前角色为保洁员但尚未选择具体员工姓名，摄像头保持关闭状态并展示醒目警示卡，选定姓名后方可解锁并开启扫描。"
        },
        {
          "id": "Tombol navigasi cepat \"Lanjut ke Ruangan Lain (Scan QR)\" pada checklist status pending review & approved serta opsi instan pada dialog sukses selesai membersihkan.",
          "en": "Quick action \"Continue to Next Room (Scan QR)\" on pending review & approved checklist screens and cleaning completion success dialog to immediately switch to next room scanner.",
          "zh": "在“等待审核”与“已审核”状态页面及打扫完成弹窗中新增“继续扫描下一间教室（扫码）”主操作按钮，快速唤起摄像头进入下一间教室扫码。"
        },
        {
          "id": "Endpoint Next.js API dan tabel database room_facility_reports serta handler save_referral & update_referral di /api/public/admission.",
          "en": "Next.js API endpoints, room_facility_reports database table, and save_referral & update_referral handlers in /api/public/admission.",
          "zh": "新增 room_facility_reports 数据表与 Next.js 接口网关，并在 /api/public/admission 中集成 save_referral 与 update_referral 处理端点。"
        },
        {
          "id": "Tampilan kartu versi rilis expandable dropdown (accordion) pada halaman Changelog (/data/feedback): rincian perubahan kini tersimpan rapi dan dapat dibuka secara interaktif dengan mengklik tombol panah ke bawah (chevron down) pada setiap kartu versi.",
          "en": "Interactive expandable dropdown cards (accordion) for release notes on the Changelog page (/data/feedback): detailed category items are cleanly tucked away and revealed upon clicking the downward chevron arrow on any version card.",
          "zh": "Changelog 更新日志页面（/data/feedback）全新支持折叠展开式下拉卡片（Accordion）：详细的更新条款默认整洁收纳，点击版本卡片右侧的向下箭头即可平滑展开查阅明细。"
        },
        {
          "id": "Tombol kontrol \"Buka Semua / Tutup Semua Detail\" serta indikator badge jumlah perubahan (+Added, ~Changed, ✓Fixed) pada kartu versi yang belum diexpand.",
          "en": "\"Expand All / Collapse All Details\" master control button and preview badges (+Added, ~Changed, ✓Fixed) on collapsed version cards.",
          "zh": "新增“展开全部 / 折叠全部详情”全局快捷按钮，并在收起状态的版本卡片上直观提供变更数量小角标（+Added、~Changed、✓Fixed）。"
        }
      ],
      "changed": [
        {
          "id": "Penataan ulang kartu petugas kebersihan aktif (#activeRoleBar): tombol \"Ganti Nama\" diposisikan rapi tepat di bawah nama petugas, dan kartu notifikasi \"Komplain Ruangan Perlu Ditangani\" ditempatkan di bawah tombol ganti nama.",
          "en": "Refined active cleaner header card (#activeRoleBar): positioned \"Change Name\" button neatly below the cleaner name, and placed \"Room Complaints Need Attention\" alert card directly beneath it.",
          "zh": "重构顶栏保洁员卡片（#activeRoleBar）：将“更换姓名”按钮置于员工姓名正下方，并将“教室报修待处理”提醒卡紧凑排列于其下方。"
        },
        {
          "id": "Pembersihan elemen redundan: menghapus tombol duplikat penanganan komplain di sebelah nama petugas serta menghapus kartu notifikasi komplain panjang dari dasar halaman scanner.",
          "en": "Eliminated redundant UI elements: removed duplicate complaint button next to cleaner name and removed the long complaints banner from the bottom of the scanner page.",
          "zh": "精简冗余操作元素：移除员工姓名旁重复的跳转按钮，并清空扫码框下方冗长的报修列表。"
        },
        {
          "id": "Pemisahan alur kebersihan ruangan: formulir ruangan kini fokus murni pada pengerjaan kebersihan harian (Foto Before -> Selesai -> Foto After) tanpa tumpang tindih dengan pelaporan komplain.",
          "en": "Streamlined room cleaning workflow: room checklist form now focuses purely on daily routine tasks (Before Photo -> Finished -> After Photo), cleanly separated from complaint management.",
          "zh": "清洁工作流程规范化：教室打卡表单回归纯粹的日常流程（打扫前照片 -> 完成 -> 打扫后照片），彻底告别与设施报修的重叠干扰。"
        },
        {
          "id": "Perapian kartu komplain aktif: menyederhanakan teks tombol menjadi \"Tangani\" dan \"Lihat Foto\", menghapus badge status berlebih, dan menyusun tombol aksi vertikal di bawah nama pelapor.",
          "en": "Refined active complaint cards: shortened buttons to \"Resolve\" and \"View Photo\", removed redundant badges, and arranged action buttons vertically below reporter details.",
          "zh": "精简待处理报修卡片布局：简化操作按钮为“处理”与“查看照片”，移除多余角标，并将操作按钮垂直排列于报修人信息下方。"
        },
        {
          "id": "Penyederhanaan formulir pelaporan: menghapus input kontak/nomor WhatsApp agar proses pelaporan kendala ruangan lebih cepat, ringkas, dan instan.",
          "en": "Simplified reporting form: removed contact/WhatsApp number field for a faster, friction-free reporting experience.",
          "zh": "简化报修表单：移除手机号/WhatsApp 输入框，实现极速免繁琐直接报修。"
        },
        {
          "id": "Penyederhanaan tampilan Step 1 Pendaftaran: menghapus tombol cetak bukti registrasi agar alur tetap ringkas, bersih, dan konsisten dengan kaidah minimalist design.",
          "en": "Streamlined Step 1 Admission view: removed print registration receipt button in favor of a cleaner minimalist layout.",
          "zh": "精简新生报名第 1 步页面：移除打印凭条按钮，保持界面极简干净。"
        },
        {
          "id": "Pilihan nama petugas kebersihan kini otomatis diingat secara permanen (localStorage) dan tersinkronisasi otomatis (auto-selected) di semua layar.",
          "en": "Selected cleaner name is now permanently remembered in localStorage and auto-selected across all views.",
          "zh": "所选保洁员姓名现已永久持久化至本地缓存（localStorage），并在所有界面实现全自动匹配选中。"
        }
      ],
      "fixed": [
        {
          "id": "Pembersihan memori posisi ruangan: setiap pengguna memilih \"Laporkan Masalah\" atau berganti peran, parameter ruangan sebelumnya otomatis di-reset dan kamera langsung diarahkan untuk memindai ruangan baru.",
          "en": "Cleared room persistence for complaints: whenever users select \"Report Issue\" or switch roles, previous room state is cleared and scanner opens immediately to scan the actual affected room.",
          "zh": "消除报修模式下的房间位置记忆：每次进入报修或切换角色时均自动清空历史房间状态并强制重新扫码。"
        },
        {
          "id": "Perampingan logo sekolah pada mobile: mengecilkan batas lebar logo resmi CCS dari 128px menjadi 78px (tinggi proporsional maks 42px) dan memadatkan header mobile dari 72px ke 56px.",
          "en": "Optimized school logo on mobile devices: reduced CCS official logo width from 128px to 78px (max proportional height 42px) and tightened mobile header height from 72px to 56px.",
          "zh": "移动端校徽尺寸紧凑化：将 CCS 校徽从 128px 缩小至 78px（最大高 42px），顶栏高度从 72px 压减至 56px。"
        },
        {
          "id": "Perbaikan aksesibilitas kartu referral: kartu referral kini tetap terlihat, dapat diisi, dan diubah di semua tahapan status pendaftaran bahkan setelah calon siswa resmi diterima.",
          "en": "Fixed referral card accessibility: referral card is now persistently positioned so parents can view, fill, or edit referral across all admission stages even after official admission.",
          "zh": "修复学生被录取后或填写档案时推荐人卡片消失的问题：推荐人卡片现已独立全局展示，家长在任何阶段均可随时查看或补录推荐人。"
        },
        {
          "id": "Perbaikan status visual Tahap 3 (Referral) pada stepper: ketika siswa telah berada di tahap lanjut namun belum mengisi referral, status tampil elegan sebagai \"Dilewati (Opsional)\".",
          "en": "Fixed visual state of Step 3 (Referral) in stepper: when applicants are at advanced stages without referral, it displays elegantly as \"Skipped (Optional)\".",
          "zh": "修复步进条第 3 步（推荐人）的视觉状态：当学生已进入后续流程且未填推荐人时，优雅展示为“已跳过（选填）”。"
        },
        {
          "id": "Scanner QR internal tanpa reload penuh: pemindaian kode QR di dalam portal kini memuat data ruangan langsung via AJAX tanpa menempelkan parameter \"?room=...\" ke dalam riwayat URL browser permanen.",
          "en": "In-app QR scanner now seamlessly loads room data via AJAX without persisting \"?room=...\" into permanent browser URL.",
          "zh": "站内二维码扫描改用 AJAX 无刷新加载，避免在浏览器地址栏遗留 \"?room=...\" 参数导致页面记忆旧房间。"
        },
        {
          "id": "Penyesuaian penutup tag container HTML (</div>) pada #scannerSection di cpanel-vendor-checklist/index.php untuk integritas struktur DOM yang valid.",
          "en": "Fixed closing container </div> tags on #scannerSection in cpanel-vendor-checklist/index.php ensuring valid DOM structure and seamless rendering.",
          "zh": "修复 cpanel-vendor-checklist/index.php 中 #scannerSection 的 HTML 闭合标签嵌套层级，保障 DOM 结构标准规范。"
        }
      ]
    }
  },
  {
    "version": "0.5.0",
    "date": "2026-11-06",
    "isLatest": false,
    "summary": {
      "id": "Pembaruan sistem pelaporan kendala menjadi Changelog publik berbasis standar Keep a Changelog 1.1.0, dialog Customer Support Desk & Bug Reporting di navbar, integrasi notifikasi bot Google Chat, serta pengelolaan tiket staf.",
      "en": "System feedback evolution into structured public Changelog based on Keep a Changelog 1.1.0 standard, global Bug Reporting dialog in navbar, Google Chat bot notification integration, and staff ticket management desk.",
      "zh": "全面升级问题反馈中心为遵循 Keep a Changelog 1.1.0 标准的公开更新日志、顶栏全局报修弹窗、Google Chat 机器人自动通知与员工工单管理大厅。"
    },
    "sections": {
      "added": [
        {
          "id": "Akses cepat tombol Bug Reporting di navbar atas yang dapat membuka modal pelaporan kendala dari halaman mana saja di sistem.",
          "en": "Quick-access Bug Reporting button on top navbar allowing staff to open bug reporting modal from anywhere in the app.",
          "zh": "在系统顶部导航栏新增“反馈与建议”快速入口，支持随时随地唤起工单上报弹窗。"
        },
        {
          "id": "Halaman Changelog publik terstruktur dengan kategori Added, Changed, dan Fixed, filter kategori, serta pencarian instan.",
          "en": "Structured public Changelog page featuring Added, Changed, and Fixed categories, filter tabs, and instant search.",
          "zh": "全新设计公开更新日志中心，严谨分类 Added、Changed 与 Fixed 更新条目，支持分类筛选与实时搜索。"
        },
        {
          "id": "Dukungan penuh Multilingual (Bahasa Indonesia, English, 中文) terintegrasi secara dinamis di seluruh modal Bug Reporting dan Changelog.",
          "en": "Full dynamic Multilingual support (Indonesian, English, Chinese) across Bug Reporting modal and Changelog.",
          "zh": "在工单提交弹窗与系统更新日志全线提供多语言（印尼语、英语、中文）无缝动态切换。"
        },
        {
          "id": "Fitur upload screenshot error langsung ke Supabase Storage (bucket attachments) dengan kompresi gambar otomatis di browser.",
          "en": "Direct error screenshot upload to Supabase Storage (attachments bucket) with automatic in-browser image compression.",
          "zh": "支持将错误截图或照片直传至 Supabase Storage 存储桶，并在浏览器端自动高效无损压缩。"
        },
        {
          "id": "Integrasi notifikasi bot Google Chat otomatis ke ruang koordinasi saat ada tiket baru maupun pembaruan status penyelesaian.",
          "en": "Automated Google Chat webhook notifications sent directly to staff space upon ticket submission and status updates.",
          "zh": "全面集成 Google Chat 机器人 Webhook，在工单提交及状态变更时自动向工作区推送结构化卡片通知。"
        },
        {
          "id": "Tab terintegrasi \"Tiket Saya\" di dalam modal Bug Reporting yang dapat diakses langsung oleh staf tanpa berpindah halaman.",
          "en": "Integrated \"My Tickets\" tab inside the Bug Reporting modal accessible instantly without page redirection.",
          "zh": "在反馈弹窗内直接内置“我的工单”选项卡，方便员工即时查看历史反馈与处理进度。"
        },
        {
          "id": "Panel pengaturan penerima notifikasi laporan masuk (Admin Only) dengan opsi aktivasi/deaktivasi staf penerima.",
          "en": "Notification recipients manager panel (Admin Only) allowing admins to toggle active staff bot notification subscribers.",
          "zh": "新增管理员专属“通知接收人配置面板”，支持灵活指派或启停接收机器人通知的教职员工。"
        }
      ],
      "changed": [
        {
          "id": "Halaman /data/feedback kini 100% didedikasikan murni untuk Changelog rilis sistem, sementara pengelolaan laporan terpusat di modal interaktif.",
          "en": "Page /data/feedback is now 100% dedicated to system release Changelog, while ticket handling is consolidated into interactive modal.",
          "zh": "/data/feedback 页面全面专注呈现系统版本更新日志，工单提交与跟进统一移至全局交互弹窗。"
        },
        {
          "id": "Penghapusan fitur voting/thumbs up lama dan pembersihan skema database agar sistem tiket lebih fokus pada penanganan kendala nyata.",
          "en": "Removed legacy upvoting/thumbs-up feature and cleaned database schema to focus squarely on practical issue resolution.",
          "zh": "彻底废弃原旧版点赞机制并精简数据库结构，聚焦高效的实际运维与故障响应。"
        },
        {
          "id": "Membuka modal pelaporan kini menyajikan 2 kartu aksi terpisah (\"Laporkan Kendala Baru\" dan \"Lihat Kendala Sedang Ditangani\") untuk transparansi alur.",
          "en": "Bug reporting modal entry now displays 2 distinct action cards (\"Report New Issue\" and \"View Ongoing Fixes\") for process transparency.",
          "zh": "弹窗首页清晰展示“提交新反馈”与“查看处理中问题”双卡片入口，增强运维透明度。"
        },
        {
          "id": "Format notifikasi bot Google Chat distandarisasi ke bahasa Inggris dengan tipografi yang bersih dan profesional.",
          "en": "Standardized Google Chat bot notification layout into English with clean, professional typography.",
          "zh": "将 Google Chat 机器人通知文案全线标准化为规范雅致的英文排版。"
        }
      ],
      "fixed": [
        {
          "id": "Penyelarasan properti URL respon (publicUrl & url) pada endpoint upload screenshot serta dukungan format clipboard screenshot.",
          "en": "Aligned response URL properties (publicUrl & url) on screenshot upload endpoint with direct clipboard screenshot support.",
          "zh": "统一截图上传接口的返回字段（publicUrl 与 url），并全面支持剪贴板图片直接粘贴上传。"
        },
        {
          "id": "Lokalisasi penuh teks antarmuka modal Bug Reporting, Customer Support Desk, dan panel admin tiket pada seluruh varian bahasa.",
          "en": "Full i18n localization of all UI strings across Bug Reporting modal, Support Desk, and admin ticket panels.",
          "zh": "全面完善反馈弹窗、客户支持台及工单状态管理界面的所有多语言字典翻译。"
        },
        {
          "id": "Perbaikan tata letak tombol Tambah Penerima di modal pengaturan notifikasi bot dan validasi form input staf.",
          "en": "Fixed layout of Add Recipient button in notification modal and improved staff selection input validation.",
          "zh": "修复机器人通知配置弹窗中“添加接收人”按钮的排版样式，并完善员工下拉选择校验。"
        }
      ]
    }
  },
  {
    "version": "0.4.0",
    "date": "2026-11-04",
    "isLatest": false,
    "summary": {
      "id": "Penambahan kurikulum PYP strand assessment matrices dan perbaikan batas paginasi data PostgREST.",
      "en": "Added PYP strand assessment matrices and PostgREST chunked pagination fixes.",
      "zh": "新增 PYP 细分评估矩阵并解决 PostgREST 分页限制。"
    },
    "sections": {
      "added": [
        {
          "id": "Modul matriks penilaian PYP Subject Strands & Approaches to Learning (ATL) dengan ekspor PDF rekap per kelas.",
          "en": "PYP Subject Strands & Approaches to Learning (ATL) assessment matrix with class PDF export.",
          "zh": "PYP 学科细分与学习方法（ATL）评估矩阵，支持导出班级 PDF 报告。"
        },
        {
          "id": "Generator PDF laporan perkembangan usia dini (Nursery Learning Progression & Developmental Milestones).",
          "en": "Nursery Learning Progression & Developmental Milestones PDF generator.",
          "zh": "幼儿园早期成长与发育里程碑 PDF 评估报告生成器。"
        }
      ],
      "changed": [
        {
          "id": "Menerapkan paginasi chunked range (1.000 baris) pada seluruh query riwayat absensi untuk mencegah pemotongan data otomatis oleh PostgREST.",
          "en": "Implemented chunked range pagination (1,000 rows) on attendance queries to prevent silent truncation.",
          "zh": "对出勤历史查询强制执行 1000 行分块分页，防止 PostgREST 静默截断数据。"
        }
      ],
      "fixed": [
        {
          "id": "Pencatatan waktu jam masuk dan keluar absensi staf kini diperhitungkan hingga presisi detik.",
          "en": "Staff check-in and check-out time calculations now accurately compute down to the second.",
          "zh": "教职工上下班打卡时间计算精确到秒。"
        }
      ]
    }
  }
];
