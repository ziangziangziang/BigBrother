import {checkHealth} from '../src/health';

const runIntegration = process.env.RUN_INTEGRATION === '1';
const describeIf = runIntegration ? describe : describe.skip;

describeIf('checkHealth (integration)', () => {
  it('reports mongo and model as healthy', async () => {
    const report = await checkHealth();

    expect(report.mongodb.ok).toBe(true);
    expect(report.model.ok).toBe(true);
  });
});
