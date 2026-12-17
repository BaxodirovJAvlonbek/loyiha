"""Owner Cloud Shell only: decrypt an envelope and update only the isolated DEMO.

No token in argv, stdout, source archives or public endpoints. Invoke after the
reviewed Cloud Run revision is healthy. Existing container configuration is kept.
"""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import urllib.request

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

PROJECT = 'braided-bee-82bjt'
REGION = 'asia-southeast1'
SERVICE = 'orom-hotelos-demo'
BOT_ID = '9150030729'
ORIGIN = 'https://orom-hotelos-demo-831916683267.asia-southeast1.run.app'
INSTANCE = PROJECT + ':' + REGION + ':ai-studio-06fb16f3'
AAD = 'HotelOS-cloud-telegram:06fb16f3-46d8-4c87-9131-527b59253cb6:' + BOT_ID


def command(arguments):
    result = subprocess.run(arguments, capture_output=True, text=True, timeout=300)
    if result.returncode:
        # Never emit stderr: provider exceptions can echo request/config contents.
        reason = 'PERMISSION_DENIED' if any(s in result.stderr.lower() for s in ['permission', 'forbidden', 'denied']) else 'CLOUD_COMMAND_FAILED'
        raise RuntimeError(reason)
    return result.stdout


def service():
    return json.loads(command(['gcloud', 'run', 'services', 'describe', SERVICE, '--region=' + REGION, '--project=' + PROJECT, '--format=json']))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)
    directory = Path.home() / 'hotelos-cloud-telegram-private'
    directory.chmod(0o700)
    envelope = json.loads((directory / 'secrets-envelope.json').read_text())
    assert envelope['v'] == 1 and envelope['alg'] == 'RSA-OAEP-SHA256+A256GCM' and envelope['aad'] == AAD
    decode = lambda key: base64.b64decode(envelope[key], validate=True)
    private_key = serialization.load_pem_private_key((directory / 'deployment-key.pem').read_bytes(), password=None)
    key = private_key.decrypt(decode('wrappedKey'), padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    config = json.loads(AESGCM(key).decrypt(decode('iv'), decode('ciphertext') + decode('tag'), AAD.encode()))
    assert config['botId'] == BOT_ID and config['token'].startswith(BOT_ID + ':') and len(config['webhookSecret']) >= 32
    request = urllib.request.Request('https://api.telegram.org/bot' + config['token'] + '/getMe', data=b'', method='POST')
    with urllib.request.urlopen(request, timeout=20) as response:
        identity = json.load(response)
    assert identity['ok'] and str(identity['result']['id']) == BOT_ID and identity['result']['username'] == 'OromHotelOSDemoBot'
    print('PRIVATE_CONFIG_VERIFIED: @OromHotelOSDemoBot; no credential output.', flush=True)
    current = service()
    assert current['metadata']['name'] == SERVICE
    app = next(c for c in current['spec']['template']['spec']['containers'] if c['name'] == 'app-container')
    assert all('valueFrom' not in item for item in app.get('env', [])), 'Existing secret references require a preserving update path'
    env = {item['name']: item.get('value', '') for item in app.get('env', [])}
    assert INSTANCE in env['SQL_HOST'] and env['SQL_DB_NAME'] == 'cloud_sql_production_database'
    print('DEMO_SERVICE_VERIFIED: ' + current['status']['latestReadyRevisionName'], flush=True)
    if not args.apply:
        print('Preflight only. Cloud environment unchanged.', flush=True)
        return
    # Refuse activation until dedicated reviewed route exists (disabled route = 404
    # on both old/new code, so caller must independently verify revision/source).
    with urllib.request.urlopen(ORIGIN + '/health/ready', timeout=30) as response:
        assert response.status == 200 and json.load(response).get('database') == 'connected'
    retained = dict(env)
    changes = {'CLOUD_DEMO_TELEGRAM_ENABLED': '1', 'CLOUD_DEMO_BOT_ID': BOT_ID,
               'CLOUD_DEMO_BOT_TOKEN': config['token'], 'CLOUD_DEMO_WEBHOOK_SECRET': config['webhookSecret']}
    env.update(changes)
    assert all(env[k] == v for k, v in retained.items() if k not in changes)
    path = directory / 'runtime-env.pending.json'
    with path.open('w') as file:
        json.dump(env, file)
    path.chmod(0o600)
    try:
        command(['gcloud', 'run', 'services', 'update', SERVICE, '--region=' + REGION, '--project=' + PROJECT,
                 '--container=app-container', '--env-vars-file=' + str(path), '--quiet', '--format=json'])
    finally:
        path.unlink(missing_ok=True)
    updated = service()
    after = next(c for c in updated['spec']['template']['spec']['containers'] if c['name'] == 'app-container')
    after_env = {item['name']: item.get('value', '') for item in after.get('env', [])}
    assert all(after_env[k] == v for k, v in env.items())
    print('DEMO_CONFIG_APPLIED: ' + updated['status']['latestReadyRevisionName'] + '; existing container environment preserved.', flush=True)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        # Whitelist only two nonsecret machine labels; never print an arbitrary exception.
        label = str(error) if type(error) is RuntimeError and str(error) in {'PERMISSION_DENIED', 'CLOUD_COMMAND_FAILED'} else type(error).__name__
        print('DEMO_CONFIG_NOT_APPLIED_OR_NOT_VERIFIED: ' + label + '; sensitive details suppressed.', flush=True)
        raise SystemExit(1)
