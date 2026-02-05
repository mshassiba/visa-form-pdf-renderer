const Redis = require('ioredis');
const fs = require('fs');
const path = require('path');
const { generate } = require('@pdfme/generator');

// Redis connection
const redis = new Redis({
  host: '127.0.0.1',
  port: 6379,
});

// Redis keys / channels
const PREFIX = '';
const QUEUE = `${PREFIX}pdfPayloads:queue`;
const PROCESSING = `${PREFIX}pdfPayloads:processing`;
const STATUS_CHANNEL = 'pdf_status_channel';

// Template and output directories
const TEMPLATE_DIR = path.resolve(__dirname, './dlTemplates');
const OUTPUT_DIR = path.resolve(__dirname, '../tempPdfs');

// Ensure output directory exists
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

// Paths
function getTemplatePath(templateName) {
  return path.join(TEMPLATE_DIR, `${templateName}.json`);
}

function getOutputPath(jobId) {
  return path.join(OUTPUT_DIR, `${jobId}.pdf`);
}

// Render PDF
async function renderPdf({ templateName, jobId, inputs }) {
  const templatePath = getTemplatePath(templateName);

  if (!fs.existsSync(templatePath)) {
    throw new Error(`Template not found: ${templatePath}`);
  }

  const template = JSON.parse(fs.readFileSync(templatePath, 'utf-8'));
  const pdf = await generate({ template, inputs });

  const outputPath = getOutputPath(jobId);
  fs.writeFileSync(outputPath, pdf);

  return outputPath;
}

// Process a single job
async function processJob(value) {
  let payload;

  try {
    payload = JSON.parse(value);
  } catch {
    console.error('❌ Invalid JSON payload:', value);
    return;
  }

  const jobId = payload.job_id;
  const templateName = payload.template;

  // Normalize inputs
  let inputs = payload.data || [];

  if (typeof inputs === 'string') {
    try {
      inputs = JSON.parse(inputs);
    } catch {
      inputs = [];
    }
  }

  if (!Array.isArray(inputs)) {
    inputs = [inputs];
  }

  console.log(`[${new Date().toISOString()}] 📦 Job received`, { jobId, templateName });

  // 🔔 Notify Laravel: processing
  await redis.publish(
    STATUS_CHANNEL,
    JSON.stringify({
      job_id: jobId,
      status: 'processing',
    })
  );

  try {
    const pdfPath = await renderPdf({ templateName, jobId, inputs });

    // 🔔 Notify Laravel: done
    await redis.publish(
      STATUS_CHANNEL,
      JSON.stringify({
        job_id: jobId,
        status: 'done',
        pdf_path: pdfPath,
        finished_at: new Date().toISOString(),
      })
    );

    console.log(`[${new Date().toISOString()}] ✅ Job finished: ${jobId}`);
  } catch (err) {
    // 🔔 Notify Laravel: failed
    await redis.publish(
      STATUS_CHANNEL,
      JSON.stringify({
        job_id: jobId,
        status: 'failed',
        error: err.message,
        finished_at: new Date().toISOString(),
      })
    );

    console.error(`[${new Date().toISOString()}] ❌ Job failed: ${jobId}`, err);
  }
}

// Worker loop
async function work() {
  console.log('🚀 PDF queue worker started...');

  while (true) {
    try {
      const value = await redis.brpoplpush(QUEUE, PROCESSING, 0);

      await processJob(value);

      // Remove from processing queue
      await redis.lrem(PROCESSING, 1, value);
    } catch (err) {
      console.error('❌ Worker error:', err);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

work();
