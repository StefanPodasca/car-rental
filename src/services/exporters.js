const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

// valoarea afisata in HTML, CSV si PDF
function formatValue(column, value) {
    if (value === null || value === undefined) return '';
    if (column.type === 'money') return Number(value).toFixed(2);
    return String(value);
}

// fontul standard din PDF nu are diacritice: le inlocuim cu literele de baza
function ascii(text) {
    return String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function allRows(data) {
    return data.totals ? [...data.rows, data.totals] : data.rows;
}

// CSV: separator ";" (Excel in limba romana), UTF-8 cu BOM
function toCsv(report, data) {
    const escape = (column, value) => {
        let text = formatValue(column, value);
        // protectie impotriva "CSV injection": celulele text nu pot incepe ca o formula
        if (column.type === 'text' && /^[=+\-@]/.test(text)) text = `'${text}`;
        return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [report.columns.map((c) => escape({ type: 'header' }, c.header)).join(';')];
    allRows(data).forEach((row) => {
        lines.push(report.columns.map((c) => escape(c, row[c.key])).join(';'));
    });
    return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// Excel (.xlsx), cu antet formatat, coloane dimensionate si filtru
async function sendXlsx(res, report, data, filename) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Platforma de inchiriere auto';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet(report.title.slice(0, 31));

    sheet.columns = report.columns.map((c) => ({ header: c.header, key: c.key, width: c.width || 15 }));
    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];

    data.rows.forEach((row) => sheet.addRow(row));
    if (data.totals) sheet.addRow(data.totals).font = { bold: true };

    report.columns.forEach((c, index) => {
        if (c.type === 'money') {
            sheet.getColumn(index + 1).eachCell((cell, rowNumber) => {
                if (rowNumber > 1) cell.numFmt = '#,##0.00';
            });
        }
    });
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: report.columns.length } };

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
}

// PDF (A4) cu tabel, antet repetat pe fiecare pagina
function sendPdf(res, report, data, filename, filterText) {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
    doc.pipe(res);

    doc.font('Helvetica-Bold').fontSize(16).fillColor('#000').text(ascii(report.title));
    doc.moveDown(0.3).font('Helvetica').fontSize(9).fillColor('#555555');
    doc.text(`Generat la ${new Date().toISOString().slice(0, 10)}`);
    if (filterText) doc.text(ascii(filterText));
    doc.moveDown();

    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const totalWidth = report.columns.reduce((sum, c) => sum + (c.width || 15), 0);
    const widths = report.columns.map((c) => ((c.width || 15) / totalWidth) * width);
    const rowHeight = 20;
    const bottom = doc.page.height - doc.page.margins.bottom;
    let y = doc.y;

    const drawRow = (cells, options = {}) => {
        if (options.fill) {
            doc.save();
            doc.rect(left, y, width, rowHeight).fill(options.fill);
            doc.restore();
        }
        doc.font(options.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('#000000');
        let x = left;
        cells.forEach((cell, i) => {
            const numeric = report.columns[i].type !== 'text';
            doc.text(ascii(cell), x + 4, y + 6, {
                width: widths[i] - 8,
                height: 12,
                ellipsis: true,
                align: numeric ? 'right' : 'left',
            });
            x += widths[i];
        });
        doc.moveTo(left, y + rowHeight).lineTo(left + width, y + rowHeight)
            .lineWidth(0.5).strokeColor('#cccccc').stroke();
        y += rowHeight;
    };

    const drawHeader = () => drawRow(report.columns.map((c) => c.header), { bold: true, fill: '#e8eef7' });
    drawHeader();

    if (data.rows.length === 0) {
        doc.font('Helvetica').fontSize(10).fillColor('#000000')
            .text('Nu exista date pentru filtrele alese.', left, y + 10);
    }

    allRows(data).forEach((row, index) => {
        if (y + rowHeight > bottom) {
            doc.addPage();
            y = doc.page.margins.top;
            drawHeader();
        }
        const isTotals = data.totals && index === data.rows.length;
        drawRow(report.columns.map((c) => formatValue(c, row[c.key])), { bold: isTotals });
    });

    doc.end();
}

module.exports = { formatValue, toCsv, sendXlsx, sendPdf };