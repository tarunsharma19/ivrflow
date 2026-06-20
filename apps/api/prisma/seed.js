/**
 * Seed: one super admin + one demo client + one client admin + a draft campaign.
 * Run with: npm run db:seed
 */
import { PrismaClient, GlobalRole, ClientRole, CampaignStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
const prisma = new PrismaClient();
async function main() {
    const superPass = await bcrypt.hash('changeme-super', 10);
    const clientPass = await bcrypt.hash('changeme-client', 10);
    const superAdmin = await prisma.user.upsert({
        where: { email: 'admin@callagent.local' },
        update: {},
        create: {
            email: 'admin@callagent.local',
            name: 'Super Admin',
            passwordHash: superPass,
            globalRole: GlobalRole.super_admin,
        },
    });
    const demoClient = await prisma.client.upsert({
        where: { slug: 'abc-realty' },
        update: {},
        create: {
            name: 'ABC Realty',
            slug: 'abc-realty',
            contactEmail: 'ops@abcrealty.local',
            defaultVoice: 'Aditi',
        },
    });
    const clientAdmin = await prisma.user.upsert({
        where: { email: 'admin@abcrealty.local' },
        update: {},
        create: {
            email: 'admin@abcrealty.local',
            name: 'ABC Realty Admin',
            passwordHash: clientPass,
        },
    });
    await prisma.clientUser.upsert({
        where: { clientId_userId: { clientId: demoClient.id, userId: clientAdmin.id } },
        update: { role: ClientRole.client_admin },
        create: {
            clientId: demoClient.id,
            userId: clientAdmin.id,
            role: ClientRole.client_admin,
        },
    });
    await prisma.campaign.create({
        data: {
            clientId: demoClient.id,
            name: 'New Project Leads — May 2026',
            purpose: 'Promote new launch, capture interest via DTMF.',
            status: CampaignStatus.draft,
            scriptText: 'नमस्ते, मैं ABC Realty से बोल रहा हूँ। यह एक संक्षिप्त ऑफर कॉल है। अगर आप अभी सुनना चाहते हैं तो 1 दबाएँ। अगर आप बाद में जानकारी लेना चाहते हैं तो 2 दबाएँ। धन्यवाद।',
            voice: 'Aditi',
            language: 'hi-IN',
            dtmfActionMap: {},
            retryPolicy: { maxAttempts: 2, retryDelaySec: 1800, retryOn: ['busy', 'no_answer'] },
            quietHours: { start: '09:00', end: '20:00', tz: 'Asia/Kolkata' },
            concurrency: 10,
            record: true,
            amd: false,
            createdById: clientAdmin.id,
        },
    });
    // eslint-disable-next-line no-console
    console.log('Seed complete.');
    // eslint-disable-next-line no-console
    console.log('Super admin: admin@callagent.local / changeme-super');
    // eslint-disable-next-line no-console
    console.log('Client admin: admin@abcrealty.local / changeme-client');
    // eslint-disable-next-line no-console
    console.log('Created user', superAdmin.email);
}
main()
    .catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exit(1);
})
    .finally(async () => {
    await prisma.$disconnect();
});
