const { generate } = require('@pdfme/generator');
const { BLANK_PDF } = require('@pdfme/common');
const path = require('path');
const fs = require('fs');

let input = '';

process.stdin.on('data', chunk => {
  input += chunk;
});

process.stdin.on('end', async () => {
  try {
    const payload = JSON.parse(input);

    const templatePath = path.join(
      __dirname,
      'templates',
      `${payload.template}.json`
    );

    const template = JSON.parse(
      fs.readFileSync(templatePath, 'utf8')
    );

    const pdf = await generate({
      template: {
        ...template,
        basePdf: BLANK_PDF,
      },
      inputs: [payload.data],
    });

    process.stdout.write(pdf);
  } catch (err) {
    process.stderr.write(err.stack);
    process.exit(1);
  }
});
