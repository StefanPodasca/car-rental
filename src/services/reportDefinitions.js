const pool = require('../db');

// Definitiile rapoartelor: titlu, coloane si interogarea care produce datele.
// type: 'text' | 'int' | 'money' (determina formatarea in HTML, CSV, Excel si PDF).

// converteste valorile numerice (PostgreSQL le intoarce ca text) in numere
function convert(columns, row) {
    const out = { ...row };
    columns.forEach((c) => {
        if (c.type === 'int') out[c.key] = parseInt(row[c.key], 10) || 0;
        if (c.type === 'money') out[c.key] = parseFloat(row[c.key]) || 0;
    });
    return out;
}

const round2 = (n) => Math.round(n * 100) / 100;

const REPORTS = {
    'venituri-lunare': {
        title: 'Venituri pe luna',
        description: 'Incasarile fiecarei luni, pe metoda de plata, cu total.',
        uses: { period: true, limit: false },
        columns: [
            { key: 'luna', header: 'Luna', type: 'text', width: 12 },
            { key: 'nr_plati', header: 'Nr. plati', type: 'int', width: 12 },
            { key: 'numerar', header: 'Numerar (lei)', type: 'money', width: 16 },
            { key: 'card', header: 'Card (lei)', type: 'money', width: 16 },
            { key: 'transfer', header: 'Transfer (lei)', type: 'money', width: 16 },
            { key: 'total', header: 'Total (lei)', type: 'money', width: 16 },
        ],
        async run({ from, to }) {
            const result = await pool.query(
                `SELECT to_char(date_trunc('month', p.data_plata), 'YYYY-MM') AS luna,
                count(*) AS nr_plati,
                COALESCE(sum(p.suma) FILTER (WHERE p.metoda = 'numerar'), 0) AS numerar,
                COALESCE(sum(p.suma) FILTER (WHERE p.metoda = 'card'), 0) AS card,
                COALESCE(sum(p.suma) FILTER (WHERE p.metoda = 'transfer'), 0) AS transfer,
                sum(p.suma) AS total
         FROM payments p
         WHERE ($1::date IS NULL OR p.data_plata >= $1::date)
           AND ($2::date IS NULL OR p.data_plata < $2::date + 1)
         GROUP BY 1
         ORDER BY 1`,
                [from, to]
            );
            const rows = result.rows.map((r) => convert(this.columns, r));
            let totals = null;
            if (rows.length > 0) {
                totals = { luna: 'TOTAL' };
                ['nr_plati', 'numerar', 'card', 'transfer', 'total'].forEach((k) => {
                    totals[k] = round2(rows.reduce((sum, r) => sum + r[k], 0));
                });
            }
            return { rows, totals };
        },
    },

    'masini-top': {
        title: 'Cele mai inchiriate masini',
        description: 'Numarul de rezervari (neanulate), zilele inchiriate si veniturile pe masina.',
        uses: { period: true, limit: true },
        columns: [
            { key: 'marca', header: 'Marca', type: 'text', width: 14 },
            { key: 'model', header: 'Model', type: 'text', width: 14 },
            { key: 'numar_inmatriculare', header: 'Nr. inmatriculare', type: 'text', width: 18 },
            { key: 'nr_rezervari', header: 'Rezervari', type: 'int', width: 12 },
            { key: 'zile_inchiriate', header: 'Zile inchiriate', type: 'int', width: 16 },
            { key: 'venit_rezervari', header: 'Venit rezervari (lei)', type: 'money', width: 22 },
        ],
        async run({ from, to, limit }) {
            const result = await pool.query(
                `SELECT c.marca, c.model, c.numar_inmatriculare,
                count(r.id) AS nr_rezervari,
                COALESCE(sum(r.data_end - r.data_start), 0) AS zile_inchiriate,
                COALESCE(sum(r.pret_total), 0) AS venit_rezervari
         FROM cars c
         LEFT JOIN rentals r ON r.car_id = c.id AND r.stare <> 'anulata'
              AND ($1::date IS NULL OR r.data_start >= $1::date)
              AND ($2::date IS NULL OR r.data_start < $2::date + 1)
         GROUP BY c.id
         ORDER BY nr_rezervari DESC, venit_rezervari DESC, c.id
         LIMIT $3`,
                [from, to, limit]
            );
            return { rows: result.rows.map((r) => convert(this.columns, r)), totals: null };
        },
    },

    'rezervari-per-client': {
        title: 'Rezervari pe client',
        description: 'Clientii cu rezervari: numarul de rezervari, suma rezervata si suma platita.',
        uses: { period: true, limit: true },
        columns: [
            { key: 'nume', header: 'Client', type: 'text', width: 24 },
            { key: 'email', header: 'Email', type: 'text', width: 28 },
            { key: 'nr_rezervari', header: 'Rezervari', type: 'int', width: 12 },
            { key: 'total_rezervari', header: 'Total rezervat (lei)', type: 'money', width: 22 },
            { key: 'total_platit', header: 'Total platit (lei)', type: 'money', width: 20 },
        ],
        async run({ from, to, limit }) {
            const result = await pool.query(
                `SELECT u.nume, u.email,
                count(r.id) AS nr_rezervari,
                COALESCE(sum(r.pret_total), 0) AS total_rezervari,
                COALESCE(sum(pl.platit), 0) AS total_platit
         FROM users u
         JOIN roles ro ON ro.id = u.role_id AND ro.nume = 'client'
         LEFT JOIN rentals r ON r.user_id = u.id AND r.stare <> 'anulata'
              AND ($1::date IS NULL OR r.data_start >= $1::date)
              AND ($2::date IS NULL OR r.data_start < $2::date + 1)
         LEFT JOIN (SELECT rental_id, sum(suma) AS platit FROM payments GROUP BY rental_id) pl
              ON pl.rental_id = r.id
         GROUP BY u.id
         HAVING count(r.id) > 0
         ORDER BY total_rezervari DESC, u.id
         LIMIT $3`,
                [from, to, limit]
            );
            return { rows: result.rows.map((r) => convert(this.columns, r)), totals: null };
        },
    },
};

module.exports = { REPORTS };