# Preview sandbox: blocks real Telegram/e-mail delivery when OUTBOUND_SANDBOX=true.
import logging
import os
from pathlib import Path

import httpx
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / '.env')
logger = logging.getLogger("outbound_guard")
BLOCKED_HOSTS = {"api.telegram.org", "api.resend.com"}

if os.environ.get("OUTBOUND_SANDBOX") == "true":
    _send = httpx.AsyncClient.send

    async def _guarded_send(self, request, *args, **kwargs):
        if request.url.host in BLOCKED_HOSTS:
            logger.warning("OUTBOUND_SANDBOX: blocked %s %s", request.method, request.url.host)
            return httpx.Response(200, json={"ok": True, "result": {"message_id": 0}, "sandbox": True}, request=request)
        return await _send(self, request, *args, **kwargs)

    httpx.AsyncClient.send = _guarded_send

    import resend

    def _blocked_email(params, *args, **kwargs):
        logger.warning("OUTBOUND_SANDBOX: blocked e-mail to %s", params.get("to"))
        return {"id": "sandbox"}

    resend.Emails.send = _blocked_email
