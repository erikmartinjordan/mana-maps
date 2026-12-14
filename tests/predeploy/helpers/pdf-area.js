// Helpers del menú «Área» del estudio PDF. El encuadre dejó de ser un
// segmentado con chip y desplegable: ahora todo vive en un único menú.
async function openArea(page) {
  if (!(await page.locator('#pdfx-area-menu').isVisible())) {
    await page.locator('#pdfx-area-trigger').click();
    await page.locator('#pdfx-area-menu').waitFor({ state: 'visible' });
  }
}

async function chooseArea(page, area) {
  await openArea(page);
  await page.locator('[data-area="' + area + '"]').click();
}

async function chooseLayer(page, name) {
  await openArea(page);
  await page.locator('[data-area-group="' + name + '"]').click();
}

async function areaValue(page) {
  return (await page.locator('#pdfx-area-value').textContent() || '').trim();
}

module.exports = { openArea, chooseArea, chooseLayer, areaValue };
