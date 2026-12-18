-- ============================================================================
-- MIGRATION: Agility Check Module (Questions, Results, Answers & Menu)
-- Jalankan script ini di Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Master Bank Soal Agility Check (HR dapat kelola lewat UI /data/agility-check)
CREATE TABLE IF NOT EXISTS public.agility_questions (
  id SERIAL PRIMARY KEY,
  question_no INTEGER NOT NULL,
  dimension VARCHAR(100) NOT NULL DEFAULT 'Dimensi 1',
  question_text TEXT NOT NULL,
  question_text_en TEXT,
  option_a TEXT NOT NULL,
  option_a_en TEXT,
  option_b TEXT NOT NULL,
  option_b_en TEXT,
  option_c TEXT NOT NULL,
  option_c_en TEXT,
  option_d TEXT NOT NULL,
  option_d_en TEXT,
  correct_answer VARCHAR(1) NOT NULL CHECK (correct_answer IN ('A', 'B', 'C', 'D')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.agility_questions
  ADD COLUMN IF NOT EXISTS question_text_en TEXT,
  ADD COLUMN IF NOT EXISTS option_a_en TEXT,
  ADD COLUMN IF NOT EXISTS option_b_en TEXT,
  ADD COLUMN IF NOT EXISTS option_c_en TEXT,
  ADD COLUMN IF NOT EXISTS option_d_en TEXT;

CREATE INDEX IF NOT EXISTS idx_agility_questions_active_no
  ON public.agility_questions (is_active, question_no, id);

-- 2. Header Hasil Pengerjaan Peserta
CREATE TABLE IF NOT EXISTS public.agility_results (
  id SERIAL PRIMARY KEY,
  nama VARCHAR(200) NOT NULL,
  posisi VARCHAR(200) NOT NULL,
  tanggal DATE NOT NULL,
  total_score INTEGER NOT NULL DEFAULT 0,
  max_score INTEGER NOT NULL DEFAULT 16,
  interpretation VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agility_results_tanggal_id
  ON public.agility_results (tanggal DESC, id DESC);

-- 3. Detail Jawaban Peserta per Soal
CREATE TABLE IF NOT EXISTS public.agility_answers (
  id SERIAL PRIMARY KEY,
  result_id INTEGER NOT NULL REFERENCES public.agility_results(id) ON DELETE CASCADE,
  question_id INTEGER REFERENCES public.agility_questions(id) ON DELETE SET NULL,
  question_no INTEGER NOT NULL,
  selected_option VARCHAR(1) CHECK (selected_option IN ('A', 'B', 'C', 'D')),
  is_correct BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agility_answers_result_qno
  ON public.agility_answers (result_id, question_no);

-- 4. Seed 16 Soal Resmi Agility Check (hanya jika tabel masih kosong)
INSERT INTO public.agility_questions (
  question_no, dimension, question_text, question_text_en,
  option_a, option_a_en, option_b, option_b_en,
  option_c, option_c_en, option_d, option_d_en,
  correct_answer, is_active
)
SELECT
  v.question_no, v.dimension, v.question_text, v.question_text_en,
  v.option_a, v.option_a_en, v.option_b, v.option_b_en,
  v.option_c, v.option_c_en, v.option_d, v.option_d_en,
  v.correct_answer, true
FROM (
  VALUES
  (1, 'Dimensi 1',
   'Anda diminta menggantikan rekan untuk memimpin sebuah kegiatan yang belum pernah Anda tangani. Waktu persiapan terbatas. Apa langkah terbaik?',
   'You are asked to fill in for a colleague to lead an event you have never handled before. Preparation time is limited. What is the best step to take?',
   'Menolak karena kegiatan tersebut bukan bagian dari tanggung jawab rutin Anda.',
   'Decline because the event is not part of your routine responsibilities.',
   'Mengumpulkan informasi penting, mengidentifikasi hal yang belum dipahami, lalu meminta arahan spesifik dari pihak terkait.',
   'Gather key information, identify what you do not yet understand, and ask relevant parties for specific guidance.',
   'Menyalin rencana kegiatan sebelumnya tanpa memeriksa kesesuaiannya.',
   'Copy the previous event plan without checking whether it still fits.',
   'Menunggu sampai rekan tersebut dapat kembali bekerja.',
   'Wait until your colleague is able to return to work.',
   'B'),
  (2, 'Dimensi 1',
   'Anda menemukan sumber belajar atau metode kerja baru yang mungkin meningkatkan hasil, tetapi belum pernah digunakan di sekolah. Apa yang sebaiknya dilakukan?',
   'You discover a new learning resource or work method that could improve outcomes, but it has never been used at the school. What should you do?',
   'Langsung menerapkannya kepada semua pihak agar perubahan cepat terjadi.',
   'Immediately apply it to everyone so that change happens quickly.',
   'Mengabaikannya karena belum menjadi praktik umum di sekolah.',
   'Ignore it because it is not yet common practice at the school.',
   'Menilai relevansi dan risikonya, mencoba dalam skala kecil, lalu mengevaluasi hasilnya.',
   'Assess its relevance and risks, test it on a small scale, and evaluate the results.',
   'Meminta orang lain memutuskan tanpa mempelajari manfaatnya.',
   'Ask someone else to decide without studying its benefits.',
   'C'),
  (3, 'Dimensi 1',
   'Setelah mengerjakan tugas, Anda mengetahui bahwa ada persyaratan penting yang sebelumnya tidak Anda pahami. Apa respons terbaik?',
   'After completing a task, you learn that there was an important requirement you did not previously understand. What is the best response?',
   'Mengakui kesenjangan pemahaman, mengklarifikasi persyaratan, dan memperbaiki hasil kerja berdasarkan informasi tersebut.',
   'Acknowledge the gap in understanding, clarify the requirements, and revise the work based on that information.',
   'Menjelaskan bahwa instruksi awal kurang lengkap dan mempertahankan hasil yang sudah dibuat.',
   'Explain that the initial instructions were incomplete and keep the work as it is.',
   'Mengubah bagian yang terlihat tanpa memastikan persyaratan sebenarnya.',
   'Modify the visible parts without verifying the actual requirements.',
   'Menunggu orang lain menunjukkan kesalahan secara rinci.',
   'Wait for others to point out the mistakes in detail.',
   'A'),
  (4, 'Dimensi 1',
   'Rekan kerja menunjukkan cara yang lebih efisien untuk menyelesaikan tugas yang selama ini Anda kerjakan dengan cara berbeda. Apa yang Anda lakukan?',
   'A colleague shows you a more efficient way to complete a task that you have always done differently. What do you do?',
   'Mempertahankan cara sendiri karena sudah terbiasa.',
   'Stick to your own method because you are already used to it.',
   'Menggunakan cara baru hanya ketika rekan tersebut mengawasi.',
   'Use the new method only when that colleague is watching.',
   'Menggabungkan kedua cara tanpa memeriksa apakah hasilnya lebih baik.',
   'Combine both methods without checking whether the result is better.',
   'Memahami alasan di balik cara baru, membandingkan hasilnya, dan mengadopsinya jika terbukti lebih efektif.',
   'Understand the reasoning behind the new method, compare the results, and adopt it if it proves more effective.',
   'D'),
  (5, 'Dimensi 2',
   'Dalam rapat, tiga pihak memberikan penjelasan yang berbeda mengenai penyebab keterlambatan sebuah proyek. Bagaimana Anda melanjutkan analisis?',
   'In a meeting, three parties give different explanations for why a project is delayed. How do you proceed with the analysis?',
   'Memilih penjelasan dari pihak yang paling senior.',
   'Choose the explanation from the most senior party.',
   'Menyusun urutan kejadian, memeriksa bukti dari setiap pihak, dan membedakan fakta dari asumsi.',
   'Reconstruct the sequence of events, verify evidence from each party, and distinguish facts from assumptions.',
   'Menganggap semua pihak memiliki kontribusi kesalahan yang sama.',
   'Assume all parties share equal responsibility for the error.',
   'Menghentikan pembahasan sampai semua pihak sepakat.',
   'Stop the discussion until all parties agree.',
   'B'),
  (6, 'Dimensi 2',
   'Anda diminta memberikan rekomendasi, tetapi data yang tersedia belum cukup untuk mendukung satu kesimpulan. Apa tindakan paling tepat?',
   'You are asked to provide a recommendation, but the available data is not yet sufficient to support a single conclusion. What is the most appropriate action?',
   'Memberikan rekomendasi yang paling umum agar keputusan tidak tertunda.',
   'Give the most general recommendation so the decision is not delayed.',
   'Menggunakan pengalaman pribadi sebagai satu-satunya dasar keputusan.',
   'Use personal experience as the sole basis for the decision.',
   'Menjelaskan keterbatasan data, mencari informasi tambahan yang paling relevan, dan menyampaikan opsi beserta risikonya.',
   'Explain the data limitations, seek the most relevant additional information, and present options along with their risks.',
   'Menunda rekomendasi tanpa memberi penjelasan atau langkah lanjutan.',
   'Postpone the recommendation without giving an explanation or next steps.',
   'C'),
  (7, 'Dimensi 2',
   'Sebuah kegiatan sekolah memiliki tujuan yang baik, tetapi evaluasi menunjukkan bahwa pendekatannya tidak sesuai dengan kebutuhan peserta. Apa yang sebaiknya dilakukan?',
   'A school activity has a good objective, but evaluation shows that its approach does not match participants'' needs. What should be done?',
   'Meninjau kembali kebutuhan peserta dan tujuan kegiatan, kemudian merancang pendekatan yang lebih sesuai.',
   'Re-examine participants'' needs and the activity''s goals, then design a more suitable approach.',
   'Mempertahankan kegiatan karena persiapannya sudah menghabiskan banyak waktu.',
   'Keep the activity as is because preparation has already taken a lot of time.',
   'Mengubah tujuan agar sesuai dengan kegiatan yang sudah dirancang.',
   'Change the goals to match the activity that has already been designed.',
   'Menghentikan kegiatan tanpa mencari alternatif.',
   'Cancel the activity without looking for alternatives.',
   'A'),
  (8, 'Dimensi 2',
   'Anda harus memilih antara dua vendor. Vendor pertama lebih murah, sedangkan vendor kedua lebih mahal tetapi menawarkan layanan purna jual yang lebih baik. Bagaimana Anda menentukan pilihan?',
   'You must choose between two vendors. The first vendor is cheaper, while the second is more expensive but offers better after-sales service. How do you make your choice?',
   'Memilih vendor termurah karena penghematan selalu menjadi prioritas.',
   'Choose the cheapest vendor because cost savings are always the top priority.',
   'Memilih vendor yang sudah dikenal tanpa membandingkan penawaran.',
   'Choose a familiar vendor without comparing the proposals.',
   'Meminta keputusan pihak lain tanpa menyiapkan analisis.',
   'Ask someone else to decide without preparing an analysis.',
   'Membandingkan total biaya, kualitas, risiko, kebutuhan, dan dampak jangka panjang sebelum merekomendasikan pilihan.',
   'Compare total cost, quality, risks, needs, and long-term impact before recommending a choice.',
   'D'),
  (9, 'Dimensi 3',
   'Seorang anggota tim kunci tiba-tiba tidak dapat hadir pada hari pelaksanaan kegiatan. Apa tindakan paling efektif?',
   'A key team member is suddenly unable to attend on the day of an event. What is the most effective action?',
   'Membatalkan kegiatan karena pembagian tugas awal tidak dapat dipenuhi.',
   'Cancel the event because the initial task distribution cannot be fulfilled.',
   'Menilai tugas yang terdampak, mengatur ulang peran berdasarkan kapasitas anggota yang tersedia, dan mengomunikasikan perubahan.',
   'Assess the affected tasks, reassign roles based on available team members'' capacity, and communicate the changes.',
   'Membebankan seluruh tugas anggota tersebut kepada satu orang yang paling berpengalaman.',
   'Assign all of that member''s tasks to the single most experienced person.',
   'Menjalankan kegiatan seperti biasa tanpa menyesuaikan pembagian tugas.',
   'Run the event as usual without adjusting task distribution.',
   'B'),
  (10, 'Dimensi 3',
   'Sekolah memperkenalkan standar dokumentasi baru di tengah semester. Sebagian pekerjaan sudah menggunakan format lama. Apa respons terbaik?',
   'The school introduces a new documentation standard mid-semester. Some work already uses the old format. What is the best response?',
   'Mengubah semua dokumen lama sekaligus tanpa menilai prioritas.',
   'Convert all old documents at once without assessing priorities.',
   'Menggunakan format lama sampai akhir tahun ajaran.',
   'Keep using the old format until the end of the school year.',
   'Memastikan tanggal penerapan dan dokumen yang terdampak, menyusun urutan penyesuaian, serta meminta klarifikasi atas bagian yang belum jelas.',
   'Confirm the effective date and affected documents, prioritize the transition order, and seek clarification on unclear points.',
   'Membiarkan setiap anggota tim memilih format masing-masing.',
   'Let each team member choose whichever format they prefer.',
   'C'),
  (11, 'Dimensi 3',
   'Jadwal kegiatan siswa berubah karena kondisi yang tidak dapat dikendalikan sekolah. Bagaimana Anda menjaga agar tujuan kegiatan tetap tercapai?',
   'A student activity schedule changes due to circumstances beyond the school''s control. How do you ensure the activity''s goals are still achieved?',
   'Mengidentifikasi tujuan yang harus dipertahankan, menyesuaikan jadwal atau metode, dan memberi informasi yang jelas kepada pihak terkait.',
   'Identify the core goals that must be preserved, adjust the schedule or method, and provide clear updates to relevant stakeholders.',
   'Menghapus tujuan yang sulit dicapai tanpa konsultasi.',
   'Remove goals that are difficult to achieve without consultation.',
   'Memaksakan jadwal awal meskipun situasinya sudah berubah.',
   'Force the original schedule even though the situation has changed.',
   'Menunggu sampai ada instruksi baru tanpa menyiapkan alternatif.',
   'Wait for new instructions without preparing any alternatives.',
   'A'),
  (12, 'Dimensi 3',
   'Anda dipindahkan sementara ke tim yang memiliki alur komunikasi dan kebiasaan kerja berbeda. Apa pendekatan terbaik?',
   'You are temporarily transferred to a team with different communication workflows and work habits. What is the best approach?',
   'Meminta tim mengikuti seluruh cara kerja Anda sebelumnya.',
   'Ask the team to follow all of your previous ways of working.',
   'Bekerja sendiri agar tidak perlu menyesuaikan diri.',
   'Work independently so you do not need to adapt.',
   'Menghindari tugas yang memerlukan koordinasi sampai masa penugasan selesai.',
   'Avoid tasks requiring coordination until the assignment ends.',
   'Memahami peran, alur komunikasi, dan ekspektasi tim, lalu menyepakati cara koordinasi yang efektif.',
   'Understand the team''s roles, communication flow, and expectations, then agree on effective ways to coordinate.',
   'D'),
  (13, 'Dimensi 4',
   'Anda diminta memperbaiki proses pendaftaran siswa yang sering mengalami keterlambatan. Apa langkah yang paling berorientasi hasil?',
   'You are asked to improve a student registration process that frequently experiences delays. What is the most results-oriented step?',
   'Menambah jumlah formulir pemeriksaan untuk semua tahap.',
   'Add more verification forms to every stage.',
   'Memetakan tahapan proses, mengidentifikasi titik keterlambatan utama, menetapkan ukuran perbaikan, dan menguji solusi.',
   'Map the process stages, identify the main bottlenecks, set improvement metrics, and test solutions.',
   'Meminta staf bekerja lebih cepat tanpa mengubah proses.',
   'Ask staff to work faster without changing the process.',
   'Mengurangi informasi yang diminta tanpa memeriksa kebutuhan administrasi.',
   'Reduce the requested information without reviewing administrative needs.',
   'B'),
  (14, 'Dimensi 4',
   'Setelah sebuah program selesai, peserta memberikan umpan balik yang beragam. Bagaimana Anda menentukan tindak lanjut?',
   'After a program concludes, participants provide varied feedback. How do you determine the follow-up actions?',
   'Hanya menggunakan komentar yang paling positif untuk laporan.',
   'Use only the most positive comments for the report.',
   'Menganggap umpan balik negatif sebagai hal yang tidak dapat dihindari.',
   'Treat negative feedback as something unavoidable.',
   'Mengelompokkan umpan balik, membandingkannya dengan tujuan program, dan menentukan perbaikan yang dapat ditindaklanjuti.',
   'Group the feedback, compare it against program goals, and identify actionable improvements.',
   'Mengulang program dengan format sama agar konsisten.',
   'Repeat the program in the exact same format for consistency.',
   'C'),
  (15, 'Dimensi 4',
   'Tim Anda berhasil mencapai target waktu, tetapi beberapa pihak yang menerima hasil pekerjaan harus melakukan banyak koreksi. Apa tindakan terbaik?',
   'Your team meets the deadline, but several recipients of the work have to make numerous corrections. What is the best action?',
   'Menelaah sumber koreksi, menyepakati standar kualitas, dan menambahkan pemeriksaan pada titik proses yang tepat.',
   'Review the root causes of the corrections, agree on quality standards, and add checkpoints at the right stages of the process.',
   'Menyatakan target tercapai karena pekerjaan diselesaikan tepat waktu.',
   'Declare the target achieved because the work was finished on time.',
   'Meminta penerima hasil pekerjaan menyesuaikan ekspektasi.',
   'Ask the recipients of the work to adjust their expectations.',
   'Menambah waktu kerja tim tanpa meninjau prosesnya.',
   'Increase the team''s working hours without reviewing the process.',
   'A'),
  (16, 'Dimensi 4',
   'Anda memiliki sumber daya terbatas untuk menjalankan tiga inisiatif, sementara semuanya dianggap penting. Bagaimana Anda menentukan alokasi?',
   'You have limited resources to run three initiatives, while all of them are considered important. How do you decide on allocation?',
   'Membagi sumber daya sama rata tanpa melihat kebutuhan masing-masing.',
   'Split the resources equally without looking at each initiative''s specific needs.',
   'Memprioritaskan inisiatif yang paling mudah diselesaikan.',
   'Prioritize the initiative that is easiest to complete.',
   'Menjalankan ketiganya sekaligus meskipun kapasitas tidak mencukupi.',
   'Run all three simultaneously even though capacity is insufficient.',
   'Membandingkan dampak, urgensi, kesesuaian dengan tujuan sekolah, kebutuhan sumber daya, dan risiko; kemudian mengomunikasikan prioritas.',
   'Compare impact, urgency, alignment with school goals, resource requirements, and risks; then communicate the priorities.',
   'D')
) AS v(
  question_no, dimension, question_text, question_text_en,
  option_a, option_a_en, option_b, option_b_en,
  option_c, option_c_en, option_d, option_d_en,
  correct_answer
)
WHERE NOT EXISTS (SELECT 1 FROM public.agility_questions LIMIT 1);

-- 5. Daftarkan Menu & Copy Role Permissions dari Psikotest (Idempotent)
DO $$
DECLARE
  v_parent_id INTEGER;
  v_agility_menu_id INTEGER;
  v_psiko_menu_id INTEGER;
BEGIN
  SELECT menu_id, menu_parent_id
    INTO v_psiko_menu_id, v_parent_id
  FROM public.menus
  WHERE menu_path = '/data/psikotest'
  LIMIT 1;

  IF v_parent_id IS NULL THEN
    v_parent_id := 112;
  END IF;

  SELECT menu_id INTO v_agility_menu_id
  FROM public.menus
  WHERE menu_path = '/data/agility-check'
  LIMIT 1;

  IF v_agility_menu_id IS NULL THEN
    INSERT INTO public.menus (menu_name, menu_path, menu_icon, menu_order, menu_parent_id, menu_show_dashboard)
    VALUES ('Agility Check', '/data/agility-check', 'fas fa-bolt', 9, v_parent_id, false)
    RETURNING menu_id INTO v_agility_menu_id;
  END IF;

  IF v_psiko_menu_id IS NOT NULL AND v_agility_menu_id IS NOT NULL THEN
    INSERT INTO public.menu_permissions (menu_id, role_id)
    SELECT v_agility_menu_id, mp.role_id
    FROM public.menu_permissions mp
    WHERE mp.menu_id = v_psiko_menu_id
      AND NOT EXISTS (
        SELECT 1 FROM public.menu_permissions existing
        WHERE existing.menu_id = v_agility_menu_id AND existing.role_id = mp.role_id
      );
  END IF;
END $$;
