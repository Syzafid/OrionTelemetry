<?php

namespace App\Services;

class DtcDecoderService
{
    /** @var array<string, string> */
    private const SYSTEM_LABELS = [
        'P' => 'Powertrain (Mesin & Transmisi)',
        'C' => 'Chassis (ABS, Rem & Kemudi)',
        'B' => 'Body (Kabin, Airbag & Kelistrikan Bodi)',
        'U' => 'Network (Komunikasi Bus CAN)',
    ];

    /**
     * Kamus ringkas kode OBD-II SAE J2012 umum otomotif & armada Mitsubishi.
     *
     * @var array<string, array{
     *     title_id: string,
     *     standard_label: string,
     *     severity: 'critical'|'warning'|'info',
     *     causes: list<string>,
     *     impact: string,
     *     action: string
     * }>
     */
    private const DICTIONARY = [
        'PENDING' => [
            'title_id' => 'Kode DTC pending terdeteksi pada ECU (Mode 0x03 kosong)',
            'standard_label' => 'Pending / Silent Diagnostic Trouble Code',
            'severity' => 'warning',
            'causes' => [
                'Gangguan transien tercatat di Mode 0x07 (Pending DTC)',
                'Kode spesifik pabrikan hanya terbaca melalui UDS',
                'Tegangan aki sempat turun saat starter kendaraan',
            ],
            'impact' => 'Belum selalu menyalakan lampu MIL penuh, tetapi berisiko menjadi DTC aktif permanen bila berulang.',
            'action' => 'Lakukan pemindaian lanjut menggunakan MUT-III/scanner dealer saat kendaraan masuk bay PDI.',
        ],
        'P0100' => [
            'title_id' => 'Gangguan sirkuit sensor aliran udara (MAF)',
            'standard_label' => 'Mass or Volume Air Flow Circuit Malfunction',
            'severity' => 'warning',
            'causes' => ['Konektor sensor MAF longgar atau berdebu', 'Elemen sensor MAF kotor', 'Kabel sinyal MAF putus/korsleting'],
            'impact' => 'Campuran bahan bakar menjadi tidak presisi, akselerasi tersendat, dan konsumsi BBM meningkat.',
            'action' => 'Periksa konektor MAF, bersihkan elemen sensor, dan pantau nilai aliran udara saat idle.',
        ],
        'P0105' => [
            'title_id' => 'Gangguan sirkuit sensor tekanan manifold (MAP)',
            'standard_label' => 'Manifold Absolute Pressure/Barometric Pressure Circuit',
            'severity' => 'warning',
            'causes' => ['Sensor MAP kotor atau rusak', 'Selang vakum bocor', 'Kabel referensi 5V terputus'],
            'impact' => 'Kalkulasi beban mesin Speed-Density tidak akurat sehingga mesin kasar atau boros BBM.',
            'action' => 'Cek selang vakum manifold, konektor MAP, dan bandingkan pembacaan kPa saat kontak ON.',
        ],
        'P0113' => [
            'title_id' => 'Sinyal sensor suhu udara masuk (IAT) terlalu tinggi',
            'standard_label' => 'Intake Air Temperature Sensor 1 Circuit High',
            'severity' => 'warning',
            'causes' => ['Konektor sensor IAT terlepas', 'Kabel sirkuit IAT putus', 'Sensor IAT rusak'],
            'impact' => 'ECU memakai nilai suhu default sehingga pengapian dan campuran BBM kurang optimal saat dingin.',
            'action' => 'Pastikan soket IAT terpasang rapat di saluran intake dan uji resistansi sensor.',
        ],
        'P0115' => [
            'title_id' => 'Gangguan sirkuit sensor suhu coolant (ECT)',
            'standard_label' => 'Engine Coolant Temperature Circuit Malfunction',
            'severity' => 'critical',
            'causes' => ['Soket sensor ECT kendor atau terkorosi', 'Sensor ECT rusak', 'Kabel sinyal putus/korsleting'],
            'impact' => 'Kipas radiator dapat bekerja tidak normal dan berisiko membuat mesin terlalu panas.',
            'action' => 'Segera cek level coolant, konektor sensor ECT, dan hentikan pemanasan panjang bila suhu tidak terbaca.',
        ],
        'P0120' => [
            'title_id' => 'Gangguan sirkuit sensor posisi throttle (TPS)',
            'standard_label' => 'Throttle/Pedal Position Sensor A Circuit',
            'severity' => 'warning',
            'causes' => ['Throttle body kotor', 'Sensor TPS aus atau konektor kendor', 'Gangguan kabel referensi 5V'],
            'impact' => 'Respons gas terlambat, idle tidak stabil, atau mobil masuk limp mode.',
            'action' => 'Inspeksi konektor throttle body dan lakukan kalibrasi ulang posisi throttle bila diperlukan.',
        ],
        'P0133' => [
            'title_id' => 'Respons sensor oksigen (O2) Bank 1 Sensor 1 lambat',
            'standard_label' => 'O2 Sensor Circuit Slow Response (Bank 1 Sensor 1)',
            'severity' => 'warning',
            'causes' => ['Sensor O2 mulai aus/terkontaminasi', 'Kebocoran pada manifold knalpot', 'Konektor kabel O2 teroksidasi'],
            'impact' => 'Koreksi bahan bakar closed-loop melambat, emisi meningkat, dan efisiensi BBM turun.',
            'action' => 'Periksa kebocoran knalpot, kondisi kabel sensor O2, dan grafik tegangan O2 saat mesin panas.',
        ],
        'P0171' => [
            'title_id' => 'Campuran bahan bakar terlalu kurus (Bank 1)',
            'standard_label' => 'System Too Lean (Bank 1)',
            'severity' => 'warning',
            'causes' => ['Kebocoran vakum pada intake', 'Tekanan bahan bakar rendah/filter kotor', 'Injektor tersumbat atau sensor MAF kotor'],
            'impact' => 'Suhu ruang bakar naik, tenaga mesin berkurang, dan potensi knocking saat akselerasi.',
            'action' => 'Cek kebocoran selang intake, pantau STFT, dan uji tekanan pompa bahan bakar.',
        ],
        'P0172' => [
            'title_id' => 'Campuran bahan bakar terlalu kaya (Bank 1)',
            'standard_label' => 'System Too Rich (Bank 1)',
            'severity' => 'warning',
            'causes' => ['Injektor bocor', 'Tekanan bahan bakar terlalu tinggi', 'Filter udara tersumbat atau sensor O2 rusak'],
            'impact' => 'Konsumsi BBM boros, bau bensin di knalpot, dan busi cepat menghitam.',
            'action' => 'Periksa kebersihan filter udara, kebocoran injektor, dan nilai koreksi STFT.',
        ],
        'P0201' => [
            'title_id' => 'Gangguan sirkuit injektor silinder 1',
            'standard_label' => 'Injector Circuit/Open - Cylinder 1',
            'severity' => 'critical',
            'causes' => ['Konektor injektor silinder 1 lepas', 'Kabel injektor putus', 'Kumparan injektor rusak'],
            'impact' => 'Mesin pincang, getaran kuat, dan risiko kerusakan catalytic converter bila dipaksakan jalan.',
            'action' => 'Periksa soket serta resistansi injektor silinder 1 sebelum menyalakan kendaraan kembali.',
        ],
        'P0300' => [
            'title_id' => 'Misfire acak terdeteksi pada beberapa silinder',
            'standard_label' => 'Random/Multiple Cylinder Misfire Detected',
            'severity' => 'critical',
            'causes' => ['Busi aus atau koil pengapian lemah', 'Kebocoran vakum atau tekanan BBM rendah', 'Kualitas bahan bakar buruk pada unit stok lama'],
            'impact' => 'Mesin bergetar keras, tenaga turun drastis, dan berpotensi merusak catalytic converter.',
            'action' => 'Hindari akselerasi tinggi, cek koil/busi, serta jadwalkan servis di bay bengkel segera.',
        ],
        'P0301' => [
            'title_id' => 'Misfire terdeteksi pada silinder 1',
            'standard_label' => 'Cylinder 1 Misfire Detected',
            'severity' => 'critical',
            'causes' => ['Busi/koil silinder 1 rusak', 'Injektor silinder 1 tersumbat', 'Kompresi silinder 1 rendah'],
            'impact' => 'Getaran mesin meningkat dan efisiensi pembakaran turun.',
            'action' => 'Periksa busi, tukar koil silinder 1 untuk isolasi masalah, lalu cek injektor.',
        ],
        'P0302' => [
            'title_id' => 'Misfire terdeteksi pada silinder 2',
            'standard_label' => 'Cylinder 2 Misfire Detected',
            'severity' => 'critical',
            'causes' => ['Busi/koil silinder 2 rusak', 'Injektor silinder 2 tersumbat', 'Kompresi silinder 2 rendah'],
            'impact' => 'Mesin pincang dan emisi tidak terbakar meningkat.',
            'action' => 'Periksa busi dan koil pengapian silinder 2 di bay servis.',
        ],
        'P0303' => [
            'title_id' => 'Misfire terdeteksi pada silinder 3',
            'standard_label' => 'Cylinder 3 Misfire Detected',
            'severity' => 'critical',
            'causes' => ['Busi/koil silinder 3 rusak', 'Injektor silinder 3 bermasalah', 'Kompresi silinder 3 rendah'],
            'impact' => 'Mesin pincang dan berisiko memperpendek umur catalytic converter.',
            'action' => 'Inspeksi busi, koil, dan kabel injektor silinder 3.',
        ],
        'P0304' => [
            'title_id' => 'Misfire terdeteksi pada silinder 4',
            'standard_label' => 'Cylinder 4 Misfire Detected',
            'severity' => 'critical',
            'causes' => ['Busi/koil silinder 4 rusak', 'Injektor silinder 4 bermasalah', 'Kompresi silinder 4 rendah'],
            'impact' => 'Getaran mesin meningkat dan tenaga menurun.',
            'action' => 'Inspeksi busi, koil, dan kabel injektor silinder 4.',
        ],
        'P0335' => [
            'title_id' => 'Gangguan sirkuit sensor posisi kruk as (CKP)',
            'standard_label' => 'Crankshaft Position Sensor A Circuit',
            'severity' => 'critical',
            'causes' => ['Sensor CKP rusak atau kotor', 'Kabel sinyal CKP terputus', 'Celah roda reluktor tidak sesuai'],
            'impact' => 'Mesin bisa sulit distarter atau mati mendadak saat beroperasi.',
            'action' => 'Jangan serahkan kendaraan ke pelanggan; periksa sensor dan wiring CKP di workshop.',
        ],
        'P0340' => [
            'title_id' => 'Gangguan sirkuit sensor posisi noken as (CMP)',
            'standard_label' => 'Camshaft Position Sensor A Circuit',
            'severity' => 'warning',
            'causes' => ['Sensor CMP rusak', 'Soket CMP longgar', 'Ketegangan rantai timing bermasalah'],
            'impact' => 'Waktu starter lebih panjang dan timing pengapian masuk mode pengaman.',
            'action' => 'Periksa konektor CMP dan lakukan pemeriksaan lanjutan sistem timing.',
        ],
        'P0401' => [
            'title_id' => 'Aliran resirkulasi gas buang (EGR) tidak mencukupi',
            'standard_label' => 'Exhaust Gas Recirculation Flow Insufficient',
            'severity' => 'warning',
            'causes' => ['Katup EGR berkerak', 'Saluran EGR tersumbat', 'Sensor tekanan diferensial bermasalah'],
            'impact' => 'Emisi NOx meningkat dan potensi knocking ringan saat beban menengah.',
            'action' => 'Jadwalkan pembersihan katup EGR saat pemeriksaan berkala.',
        ],
        'P0420' => [
            'title_id' => 'Efisiensi catalytic converter Bank 1 di bawah ambang batas',
            'standard_label' => 'Catalyst System Efficiency Below Threshold (Bank 1)',
            'severity' => 'warning',
            'causes' => ['Catalytic converter mulai menurun', 'Sensor O2 hilir melambat', 'Kebocoran pada sistem knalpot'],
            'impact' => 'Emisi gas buang melebihi standar, namun biasanya tidak langsung menghentikan kendaraan.',
            'action' => 'Bandingkan grafik O2 depan/belakang dan cek kebocoran knalpot.',
        ],
        'P0442' => [
            'title_id' => 'Kebocoran kecil pada sistem penguapan bahan bakar (EVAP)',
            'standard_label' => 'Evaporative Emission System Leak Detected (Small)',
            'severity' => 'info',
            'causes' => ['Tutup tangki BBM kurang rapat', 'Karet seal tutup tangki getas', 'Selang purge EVAP retak halus'],
            'impact' => 'Tidak memengaruhi keselamatan langsung, namun lampu indikator mesin dapat menyala.',
            'action' => 'Pastikan tutup tangki BBM terkunci rapat dan periksa selang EVAP.',
        ],
        'P0455' => [
            'title_id' => 'Kebocoran besar pada sistem EVAP',
            'standard_label' => 'Evaporative Emission System Leak Detected (Large)',
            'severity' => 'warning',
            'causes' => ['Tutup tangki BBM terbuka atau rusak', 'Selang canister EVAP terlepas', 'Purge valve macet terbuka'],
            'impact' => 'Uap bensin keluar ke udara dan campuran idle dapat terganggu.',
            'action' => 'Cek tutup tangki BBM dan seluruh jalur selang canister EVAP.',
        ],
        'P0500' => [
            'title_id' => 'Gangguan sensor kecepatan kendaraan (VSS)',
            'standard_label' => 'Vehicle Speed Sensor A',
            'severity' => 'warning',
            'causes' => ['Sensor kecepatan roda/transmisi rusak', 'Kabel VSS putus', 'Gangguan sinyal dari modul ABS'],
            'impact' => 'Speedometer tidak akurat dan perpindahan gigi otomatis dapat terasa kasar.',
            'action' => 'Periksa sensor kecepatan serta status kode pada modul ABS.',
        ],
        'P0562' => [
            'title_id' => 'Tegangan sistem kelistrikan terlalu rendah',
            'standard_label' => 'System Voltage Low',
            'severity' => 'critical',
            'causes' => ['Aki 12V lemah/soak di stock yard', 'Alternator tidak mengisi normal', 'Terminal aki kendur atau terkorosi'],
            'impact' => 'Risiko gagal starter, modul elektronik reset, dan munculnya kode DTC palsu berantai.',
            'action' => 'Ukur tegangan terminal aki, kencangkan klem, lalu lakukan pengisian/uji beban aki.',
        ],
        'P0563' => [
            'title_id' => 'Tegangan sistem kelistrikan terlalu tinggi',
            'standard_label' => 'System Voltage High',
            'severity' => 'critical',
            'causes' => ['Regulator tegangan alternator rusak', 'Kabel sense alternator bermasalah', 'Overcharging dari charger eksternal'],
            'impact' => 'Berpotensi merusak aki, lampu, dan modul elektronik sensitif kendaraan.',
            'action' => 'Matikan mesin bila tegangan melebihi 15,2 V dan periksa alternator di bengkel.',
        ],
        'P0606' => [
            'title_id' => 'Gangguan prosesor internal ECM/PCM',
            'standard_label' => 'ECM/PCM Processor Fault',
            'severity' => 'critical',
            'causes' => ['Tegangan suplai ECU tidak stabil', 'Konektor/grounding ECU buruk', 'Kerusakan internal modul ECU'],
            'impact' => 'Kendaraan dapat masuk limp mode atau mogok sewaktu-waktu.',
            'action' => 'Periksa tegangan dan grounding ECU sebelum eskalasi ke tim diagnosa pabrikan.',
        ],
        'P0700' => [
            'title_id' => 'Permintaan MIL dari sistem kontrol transmisi (TCM)',
            'standard_label' => 'Transmission Control System (MIL Request)',
            'severity' => 'critical',
            'causes' => ['Ada DTC aktif di modul transmisi AT/CVT', 'Suhu/tekanan oli transmisi abnormal', 'Gangguan solenoid transmisi'],
            'impact' => 'Performa perpindahan gigi terganggu atau terkunci pada rasio pengaman.',
            'action' => 'Lakukan pemindaian langsung pada modul TCM menggunakan scanner dealer.',
        ],
        'C0035' => [
            'title_id' => 'Gangguan sensor kecepatan roda depan kiri (ABS)',
            'standard_label' => 'Left Front Wheel Speed Sensor Circuit',
            'severity' => 'critical',
            'causes' => ['Sensor ABS depan kiri kotor/rusak', 'Kabel sensor terjepit atau putus', 'Bearing magnetik roda bermasalah'],
            'impact' => 'Sistem ABS, ESC, dan kontrol traksi dapat dinonaktifkan sementara.',
            'action' => 'Periksa fisik kabel/sensor roda depan kiri sebelum unit digunakan test drive.',
        ],
        'C0040' => [
            'title_id' => 'Gangguan sensor kecepatan roda depan kanan (ABS)',
            'standard_label' => 'Right Front Wheel Speed Sensor Circuit',
            'severity' => 'critical',
            'causes' => ['Sensor ABS depan kanan kotor/rusak', 'Kabel sensor putus', 'Celah tone ring tidak tepat'],
            'impact' => 'Fitur pengereman anti-terkunci ABS tidak aktif optimal.',
            'action' => 'Bersihkan dan uji sensor kecepatan roda depan kanan.',
        ],
        'C1201' => [
            'title_id' => 'Modul rem/ABS mendeteksi gangguan dari sistem mesin',
            'standard_label' => 'Engine Control System Malfunction (ABS/VSC)',
            'severity' => 'warning',
            'causes' => ['Terdapat kode DTC aktif di ECU mesin', 'Komunikasi data torsi mesin terputus'],
            'impact' => 'Kontrol stabilitas dapat dinonaktifkan sampai gangguan mesin ditangani.',
            'action' => 'Tangani terlebih dahulu kode Pxxxx pada ECU mesin.',
        ],
        'B1000' => [
            'title_id' => 'Kesalahan internal modul bodi/ECU kabin (ETACS)',
            'standard_label' => 'Body Control Module Internal Fault',
            'severity' => 'warning',
            'causes' => ['Penurunan tegangan aki mendadak', 'Gangguan grounding modul bodi', 'Kerusakan internal BCM'],
            'impact' => 'Fungsi kenyamanan kabin (lampu, wiper, pengunci pintu) bisa terganggu.',
            'action' => 'Pastikan aki sehat, cek konektor BCM, lalu verifikasi dengan scanner dealer.',
        ],
        'B1200' => [
            'title_id' => 'Gangguan sirkuit sistem kontrol iklim / AC kabin',
            'standard_label' => 'Climate Control Pushbutton / Module Fault',
            'severity' => 'info',
            'causes' => ['Panel tombol AC bermasalah', 'Kabel koneksi panel longgar', 'Sensor suhu kabin tidak terbaca'],
            'impact' => 'Pengaturan suhu atau blower AC kabin tidak merespons dengan baik.',
            'action' => 'Periksa fungsi panel AC dan konektor di belakang dasbor saat inspeksi PDI.',
        ],
        'B1473' => [
            'title_id' => 'Gangguan motor blower AC kabin',
            'standard_label' => 'Blower Motor Circuit Open/Short',
            'severity' => 'info',
            'causes' => ['Sekring/relay blower putus', 'Resistor blower rusak', 'Motor blower macet'],
            'impact' => 'Hembusan udara AC berkurang atau mati total.',
            'action' => 'Cek sekring, relay, dan arus motor blower di bay servis.',
        ],
        'U0001' => [
            'title_id' => 'Gangguan jalur komunikasi High-Speed CAN Bus',
            'standard_label' => 'High Speed CAN Communication Bus Fault',
            'severity' => 'critical',
            'causes' => ['Kabel CAN-H/CAN-L putus atau korsleting', 'Resistansi terminasi tidak normal', 'Salah satu modul kendaraan mengalami gangguan daya'],
            'impact' => 'Komunikasi antar ECU terganggu sehingga beberapa indikator peringatan menyala bersamaan.',
            'action' => 'Cabut aksesori tambahan jika ada, periksa tegangan aki dan kontinuitas bus CAN.',
        ],
        'U0100' => [
            'title_id' => 'Kehilangan komunikasi dengan ECU mesin (ECM/PCM)',
            'standard_label' => 'Lost Communication With ECM/PCM A',
            'severity' => 'critical',
            'causes' => ['Tegangan aki terlalu rendah', 'Sekring/relay utama ECU bermasalah', 'Kabel bus CAN antara modul putus'],
            'impact' => 'Kendaraan tidak dapat distarter atau panel instrumen kehilangan data mesin.',
            'action' => 'Periksa tegangan aki, sekring utama, dan konektor bus CAN dengan segera.',
        ],
        'U0101' => [
            'title_id' => 'Kehilangan komunikasi dengan modul transmisi (TCM)',
            'standard_label' => 'Lost Communication With TCM',
            'severity' => 'critical',
            'causes' => ['Gangguan suplai daya TCM', 'Konektor harness transmisi longgar/lembap', 'Jalur CAN bus terganggu'],
            'impact' => 'Indikator posisi gigi tidak tampil normal dan transmisi masuk mode aman.',
            'action' => 'Cek suplai daya aki, sekring TCM, dan soket harness transmisi.',
        ],
        'U0121' => [
            'title_id' => 'Kehilangan komunikasi dengan modul ABS',
            'standard_label' => 'Lost Communication With Anti-Lock Brake System Module',
            'severity' => 'critical',
            'causes' => ['Sekring ABS putus', 'Konektor modul ABS teroksidasi', 'Gangguan kabel CAN bus'],
            'impact' => 'Sistem ABS dan kontrol traksi tidak berfungsi.',
            'action' => 'Periksa sekring ABS, kondisi aki, dan konektor modul rem.',
        ],
        'U0140' => [
            'title_id' => 'Kehilangan komunikasi dengan Body Control Module (BCM/ETACS)',
            'standard_label' => 'Lost Communication With Body Control Module',
            'severity' => 'warning',
            'causes' => ['Tegangan aki drop', 'Konektor BCM longgar', 'Gangguan jaringan CAN body'],
            'impact' => 'Fitur kelistrikan bodi seperti central lock atau lampu interior dapat gagal merespons.',
            'action' => 'Cek kesehatan aki dan koneksi modul bodi sebelum PDI selesai.',
        ],
        'U0155' => [
            'title_id' => 'Kehilangan komunikasi dengan panel instrumen (IPC)',
            'standard_label' => 'Lost Communication With Instrument Panel Cluster',
            'severity' => 'warning',
            'causes' => ['Kabel bus CAN ke panel instrumen terganggu', 'Sekring panel meter putus', 'Reset akibat aki lemah'],
            'impact' => 'Informasi kecepatan, bahan bakar, atau indikator mesin pada cluster tidak tampil.',
            'action' => 'Cek sekring cluster, tegangan aki, dan soket belakang panel meter.',
        ],
    ];

    /**
     * Ekstrak daftar kode DTC unik dari field payload `dtc` dan `dtc_cnt`.
     *
     * @return list<string>
     */
    public function parseCodesFromPayload(string $rawDtc, int $dtcCnt): array
    {
        $upper = strtoupper(trim($rawDtc));
        $codes = [];

        if ($upper !== '' && ! in_array($upper, ['NONE', 'OK', '-', 'NULL'], true)) {
            $tokens = preg_split('/[\s,;|\/]+/', $upper) ?: [];
            foreach ($tokens as $token) {
                $clean = trim($token);
                if (preg_match('/^[PCBU][0-9A-F]{4}$/', $clean) === 1) {
                    $codes[$clean] = true;
                }
            }
        }

        if ($codes === [] && $dtcCnt > 0) {
            return ['PENDING'];
        }

        return array_keys($codes);
    }

    /**
     * @return array{
     *     code: string,
     *     system: string,
     *     system_label: string,
     *     title_id: string,
     *     standard_label: string,
     *     severity_default: 'critical'|'warning'|'info',
     *     possible_causes: list<string>,
     *     impact: string,
     *     recommended_action: string,
     *     is_exact_match: bool
     * }
     */
    public function decode(string $rawCode): array
    {
        $code = strtoupper(trim($rawCode));
        if ($code === '') {
            $code = 'PENDING';
        }

        $firstChar = $code[0] ?? 'P';
        $system = array_key_exists($firstChar, self::SYSTEM_LABELS) ? $firstChar : 'P';
        $systemLabel = self::SYSTEM_LABELS[$system];

        if (isset(self::DICTIONARY[$code])) {
            $entry = self::DICTIONARY[$code];

            return [
                'code' => $code,
                'system' => $system,
                'system_label' => $systemLabel,
                'title_id' => $entry['title_id'],
                'standard_label' => $entry['standard_label'],
                'severity_default' => $entry['severity'],
                'possible_causes' => $entry['causes'],
                'impact' => $entry['impact'],
                'recommended_action' => $entry['action'],
                'is_exact_match' => true,
            ];
        }

        return $this->decodeFallbackByPrefix($code, $system, $systemLabel);
    }

    /**
     * @return array{
     *     code: string,
     *     system: string,
     *     system_label: string,
     *     title_id: string,
     *     standard_label: string,
     *     severity_default: 'critical'|'warning'|'info',
     *     possible_causes: list<string>,
     *     impact: string,
     *     recommended_action: string,
     *     is_exact_match: bool
     * }
     */
    private function decodeFallbackByPrefix(string $code, string $system, string $systemLabel): array
    {
        $digit2 = $code[1] ?? '0';
        $digit3 = $code[2] ?? '0';
        $isGeneric = in_array($digit2, ['0', '2'], true);
        $scopeLabel = $isGeneric ? 'Standar SAE J2012' : 'Spesifik Pabrikan (OEM)';

        if ($system === 'P') {
            [$subTitle, $severity] = match ($digit3) {
                '1' => ['Sistem Pengukuran Udara & Bahan Bakar', 'warning'],
                '2' => ['Sistem Injeksi Bahan Bakar', 'warning'],
                '3' => ['Sistem Pengapian & Misfire', 'critical'],
                '4' => ['Sistem Kontrol Emisi Tambahan', 'warning'],
                '5' => ['Kontrol Kecepatan, Idle & Tegangan Sistem', 'warning'],
                '6' => ['Komputer Kontrol Mesin & Output Sirkuit', 'critical'],
                '7', '8', '9' => ['Sistem Transmisi & Drivetrain', 'critical'],
                default => ['Sistem Powertrain Umum', 'warning'],
            };

            return [
                'code' => $code,
                'system' => 'P',
                'system_label' => $systemLabel,
                'title_id' => "{$subTitle} ({$scopeLabel})",
                'standard_label' => "Powertrain Diagnostic Code {$code} ({$scopeLabel})",
                'severity_default' => $severity,
                'possible_causes' => [
                    'Konektor sensor atau aktuator terkait kotor/longgar',
                    'Perubahan nilai pembacaan di luar ambang ECU',
                    'Gangguan suplai daya atau grounding sirkuit terkait',
                ],
                'impact' => 'Dapat memengaruhi efisiensi mesin, emisi, atau menyalakan lampu MIL pada panel instrumen.',
                'recommended_action' => 'Verifikasi data freeze-frame dan lakukan pemeriksaan menggunakan scanner dealer Mitsubishi.',
                'is_exact_match' => false,
            ];
        }

        if ($system === 'C') {
            return [
                'code' => $code,
                'system' => 'C',
                'system_label' => $systemLabel,
                'title_id' => "Gangguan Sistem Chassis / ABS / Kemudi ({$scopeLabel})",
                'standard_label' => "Chassis Diagnostic Code {$code} ({$scopeLabel})",
                'severity_default' => 'critical',
                'possible_causes' => [
                    'Sensor kecepatan roda atau sudut kemudi terganggu',
                    'Harness kabel area roda lembap atau rusak',
                    'Tegangan aki turun saat modul rem melakukan self-check',
                ],
                'impact' => 'Berpotensi menonaktifkan ABS, kontrol stabilitas, atau bantuan kemudi.',
                'recommended_action' => 'Tunda serah terima atau test drive hingga modul chassis diperiksa teknisi.',
                'is_exact_match' => false,
            ];
        }

        if ($system === 'B') {
            return [
                'code' => $code,
                'system' => 'B',
                'system_label' => $systemLabel,
                'title_id' => "Gangguan Sistem Bodi & Kelistrikan Kabin ({$scopeLabel})",
                'standard_label' => "Body Diagnostic Code {$code} ({$scopeLabel})",
                'severity_default' => 'info',
                'possible_causes' => [
                    'Gangguan konektor kelistrikan kabin atau sensor kenyamanan',
                    'Tegangan aki rendah memicu error modul BCM/ETACS',
                    'Komponen bodi/AC memerlukan inspeksi fisik',
                ],
                'impact' => 'Umumnya memengaruhi fitur kenyamanan kabin; tetap periksa jika menyangkut sistem keselamatan.',
                'recommended_action' => 'Catat gejala kabin terkait dan periksa saat tahapan inspeksi PDI.',
                'is_exact_match' => false,
            ];
        }

        return [
            'code' => $code,
            'system' => 'U',
            'system_label' => $systemLabel,
            'title_id' => "Gangguan Komunikasi Jaringan Bus CAN ({$scopeLabel})",
            'standard_label' => "Network Communication Code {$code} ({$scopeLabel})",
            'severity_default' => 'critical',
            'possible_causes' => [
                'Tegangan aki lemah sehingga modul reset tidak serempak',
                'Kabel CAN-H/CAN-L terganggu atau konektor longgar',
                'Salah satu modul elektronik tidak merespons di bus CAN',
            ],
            'impact' => 'Komunikasi antar ECU dapat terputus dan memicu banyak indikator peringatan bersamaan.',
            'recommended_action' => 'Periksa kestabilan tegangan aki 12V terlebih dahulu lalu diagnosa jaringan CAN di workshop.',
            'is_exact_match' => false,
        ];
    }
}
