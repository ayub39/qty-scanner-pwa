# Qty Scanner PWA

Qty Scanner adalah PWA lokal untuk memfoto tabel produksi, meminta Gemini membaca kolom `Qty`/`Cetak`, lalu menjumlahkan angka hasil scan.

## Model Gemini

Aplikasi mematok **`gemini-2.5-flash-lite`** sebagai model default dan rekomendasi. Model stabil ini cocok dengan endpoint REST yang dipakai aplikasi (`v1beta/models/{model}:generateContent`), mendukung input gambar, dan dapat mengembalikan JSON terstruktur untuk OCR ringan tanpa memakai model Pro atau preview.

Pilihan model di pengaturan berasal dari `gemini-config.js`:

- `gemini-2.5-flash-lite` — default stabil dan rekomendasi.
- `gemini-2.5-flash` — alternatif yang lebih kuat jika kuota/akun mendukung.
- `gemini-flash-latest` — alias kompatibilitas; tidak dijadikan default karena target dan karakteristiknya dapat berubah tanpa deployment aplikasi.

Nilai lama yang tersimpan di `localStorage.qs_model`, termasuk `gemini-3.1-flash-lite` dan ID Gemini 2.0/1.5 lama yang dikenal, dimigrasikan ke default saat dibaca. Jika model non-default benar-benar ditolak sebagai tidak tersedia, aplikasi mencoba fallback ke `gemini-2.5-flash-lite` paling banyak satu kali. Error autentikasi, payload rusak, rate limit, hasil kosong, dan error parsing tetap ditampilkan ke pengguna tanpa disamarkan sebagai fallback model.

## Keamanan API key

API key tidak disimpan di source, service worker, atau backend. Pengguna memasukkan AI Studio API key sendiri melalui dialog pengaturan, lalu aplikasi menyimpannya hanya di browser pengguna dengan key `localStorage.qs_api_key`. Request scan dikirim langsung dari browser ke `generativelanguage.googleapis.com`, dan service worker sengaja tidak meng-cache request atau response Gemini.

## Menjalankan lokal

Jalankan dari root repository dengan server statis lokal, misalnya:

```sh
python3 -m http.server 8080
```

Buka `http://localhost:8080/index.html`, isi API key lewat tombol pengaturan, pilih model bila perlu, lalu ambil atau unggah foto tabel.

## Verifikasi

Perintah validasi Node:

```sh
node --check gemini-config.js && node --check sw.js && node --check tests/gemini-config.test.js
node --test tests/gemini-config.test.js
```

Service worker memakai cache versi baru yang menyertakan `index.html` dan `gemini-config.js` bersama-sama, sementara seluruh request ke Gemini tetap network-only.
