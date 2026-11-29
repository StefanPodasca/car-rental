const express = require('express');
const { REPORTS } = require('../services/reportDefinitions');
const { formatValue, toCsv, sendXlsx, sendPdf } = require('../services/exporters');

const router = express.Router();
const FORMATS = ['html', 'csv', 'xlsx', 'pdf'];

// data valida in format AAAA-LL-ZZ (respinge si 2026-02-31)
function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// filtrele raportului: perioada (optionala) si numarul de randuri
function parseParams(query) {
    const from = (query.from || '').trim() || null;
    const to = (query.to || '').trim() || null;
    if (from && !validDate(from)) return { error: 'Data de inceput nu este valida.' };
    if (to && !validDate(to)) return { error: 'Data de sfarsit nu este valida.' };
    if (from && to && to < from) {
        return { error: 'Data de sfarsit nu poate fi inainte de data de inceput.' };
    }
    let limit = parseInt(query.limit, 10);
    if (!(limit >= 1)) limit = 10;
    if (limit > 100) limit = 100;
    return { params: { from, to, limit } };
}

function describeFilters(report, params) {
    const parts = [];
    if (report.uses.period) parts.push(`Perioada: ${params.from || 'inceput'} - ${params.to || 'prezent'}`);
    if (report.uses.limit) parts.push(`Primele ${params.limit}`);
    return parts.join(' | ');
}

// lista rapoartelor, cu filtrele fiecaruia
router.get('/', (req, res) => {
    res.render('reports/index', { reports: REPORTS, error: null });
});

// un raport, in formatul cerut (html implicit)
router.get('/:name', async (req, res, next) => {
    const report = REPORTS[req.params.name];
    if (!report) return res.status(404).send('Raport inexistent');

    const format = req.query.format || 'html';
    if (!FORMATS.includes(format)) return res.status(400).send('Format necunoscut');

    const parsed = parseParams(req.query);
    if (parsed.error) {
        return res.status(400).render('reports/index', { reports: REPORTS, error: parsed.error });
    }

    try {
        const data = await report.run(parsed.params);
        const filterText = describeFilters(report, parsed.params);
        const filename = `${req.params.name}-${new Date().toISOString().slice(0, 10)}`;

        if (format === 'csv') {
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
            return res.send(toCsv(report, data));
        }
        if (format === 'xlsx') return await sendXlsx(res, report, data, filename);
        if (format === 'pdf') return sendPdf(res, report, data, filename, filterText);

        const exportQuery = new URLSearchParams();
        if (report.uses.period && parsed.params.from) exportQuery.set('from', parsed.params.from);
        if (report.uses.period && parsed.params.to) exportQuery.set('to', parsed.params.to);
        if (report.uses.limit) exportQuery.set('limit', parsed.params.limit);
        res.render('reports/view', {
            report, name: req.params.name, data, filterText,
            exportQuery: exportQuery.toString(), fmt: formatValue,
        });
    } catch (err) {
        next(err);
    }
});

module.exports = router;