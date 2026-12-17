"""Build a nonsecret cloud-only source overlay; never reads runtime credentials."""
from pathlib import Path
from datetime import datetime, timezone
import json
import shutil
import sys
import zipfile

root = Path(__file__).resolve().parents[2]
if len(sys.argv) != 2:
    raise RuntimeError('Pass the freshly exported AI Studio source ZIP; stale baselines are refused')
source = Path(sys.argv[1]).resolve(strict=True)
destination = root / '.hotelos-demo/cloud-telegram' / ('source-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S'))
destination.mkdir(parents=True, exist_ok=False)
with zipfile.ZipFile(source) as archive:
    for info in archive.infolist():
        target = (destination / info.filename).resolve()
        if not target.is_relative_to(destination.resolve()):
            raise RuntimeError('Unsafe source archive path')
    archive.extractall(destination)

def patch(name, before, after):
    path = destination / name
    text = path.read_text(encoding='utf-8')
    if text.count(before) != 1:
        raise RuntimeError('Unexpected source baseline: ' + name)
    path.write_text(text.replace(before, after), encoding='utf-8')

for name in ['cloud-telegram.ts', 'cloud-telegram-security.ts', 'cloud-telegram-ledger.ts']:
    shutil.copyfile(root / 'apps/api/src' / name, destination / 'apps/api/src' / name)
patch('apps/api/src/app.ts', "import 'reflect-metadata';", "import 'reflect-metadata';\nimport { CloudTelegramController, CloudTelegramService } from './cloud-telegram';\nimport { CloudTelegramLedger } from './cloud-telegram-ledger';")
patch('apps/api/src/app.ts', 'const controllers = [', 'const controllers = [CloudTelegramController, ')
patch('apps/api/src/app.ts', 'const businessServices = [', 'const businessServices = [CloudTelegramService, CloudTelegramLedger, ')
patch('apps/api/src/security.ts', "import { Database } from './database';", "import { Database } from './database';\nimport { authorizeCloudWebhook } from './cloud-telegram-security';")
patch('apps/api/src/security.ts', "const targets = [context.getHandler(), context.getClass()];", "const targets = [context.getHandler(), context.getClass()];\n    if (this.reflector.getAllAndOverride<boolean>('cloudTelegramWebhook', targets)) {\n      await authorizeCloudWebhook(this.db, request);\n      return true;\n    }")
# This change exists only in the isolated cloud artifact. Local role eligibility is unchanged.
patch('apps/api/src/telegram.ts', "const eligible = ['HOUSEKEEPER', 'CHEF'] as const;", "const eligible = ['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPER', 'CHEF'] as const;")
patch('apps/web/src/components/staff.tsx', "['HOUSEKEEPER', 'CHEF'].includes(staff.role)", "['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPER', 'CHEF'].includes(staff.role)")
patch('apps/web/src/components/telegram-management.tsx', 'faqat tozalovchi va oshpaz hisoblari uchun', 'Cloud DEMO xodim hisobi uchun')
patch('apps/web/src/components/telegram-management.tsx', 'hisob faol bo‘lishi va tozalovchi yoki oshpaz vazifasida bo‘lishi kerak.', 'hisob faol bo‘lishi kerak; vazifani faqat administrator belgilaydi.')
# Dedicated server-to-server route; existing browser API proxy / Origin / CSRF remain untouched.
patch('server.ts', "if (req.url === '/health' || req.url === '/health/ready') {", "const isDemoWebhook = req.url === '/telegram/demo/webhook';\n    if (isDemoWebhook && req.method !== 'POST') { res.writeHead(404); res.end(); return; }\n    if (isDemoWebhook || req.url === '/health' || req.url === '/health/ready') {")
patch('server.ts', 'path: req.url,', "path: isDemoWebhook ? '/cloud-demo/telegram/webhook' : req.url,")
# No startup seed or migration: existing synthetic database is mandatory.
patch('server.ts', 'await seed.ensureCloudDemoSeed(apiApp);', "const { Database } = rootRequire('./apps/api/dist/database.js');\n  const marker = await apiApp.get(Database).setting.findUnique({ where: { key: 'syntheticDemo' } });\n  if (!marker?.value || marker.value.synthetic !== true) throw new Error('Existing synthetic DEMO database required; startup seeding disabled');")
patch('server.ts', 'const { api, seed } = loadBackendModules();', 'const { api } = loadBackendModules();')
api_package = destination / 'apps/api/package.json'
package = json.loads(api_package.read_text(encoding='utf-8'))
package['dependencies']['grammy'] = '^1.38.3'
api_package.write_text(json.dumps(package, indent=2) + '\n', encoding='utf-8')
package_path = destination / 'package.json'
package = json.loads(package_path.read_text(encoding='utf-8'))
package['scripts']['build'] = 'npm run build -w @hotel-os/shared && npm run build -w @hotel-os/api && npm run build -w @hotel-os/web'
package_path.write_text(json.dumps(package, indent=2) + '\n', encoding='utf-8')
archive_path = destination.with_suffix('.zip')
with zipfile.ZipFile(archive_path, 'w', zipfile.ZIP_DEFLATED) as archive:
    for path in destination.rglob('*'):
        if path.is_file():
            relative = path.relative_to(destination)
            if any(part in {'.git', 'node_modules', '.hotelos', '.hotelos-demo', 'logs'} for part in relative.parts) or path.name.startswith('.env') and path.name != '.env.example':
                raise RuntimeError('Private/build file found in source artifact')
            archive.write(path, relative.as_posix())
print('Prepared nonsecret isolated cloud source:', archive_path)
