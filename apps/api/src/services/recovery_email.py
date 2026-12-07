"""Send account links through the configured SMTP relay."""

from email.message import EmailMessage
import smtplib
import ssl
from urllib.parse import quote, urlsplit

import structlog

from src.core.config import settings

logger = structlog.get_logger()


def configured() -> bool:
    site = urlsplit(settings.PUBLIC_APP_URL)
    secure_site = site.scheme == "https" or (
        settings.ENVIRONMENT != "production" and site.hostname in {"localhost", "127.0.0.1", "::1"}
    )
    secure_smtp = settings.SMTP_SECURITY != "none" or (
        settings.ENVIRONMENT != "production" and settings.SMTP_HOST in {"localhost", "127.0.0.1", "::1"}
    )
    return bool(settings.SMTP_HOST and settings.SMTP_FROM and site.hostname and secure_site and secure_smtp)


def send(email: str, token: str) -> None:
    url = f"{settings.PUBLIC_APP_URL.rstrip('/')}/auth/recover#token={quote(token, safe='')}"
    message = EmailMessage()
    message["From"] = settings.SMTP_FROM
    message["To"] = email
    message["Subject"] = "Redefina sua senha do VesteAI"
    message.set_content(
        f"Para criar uma nova senha, abra o link abaixo em até 30 minutos.\n\n{url}\n\n"
        "Se você não solicitou a troca, pode ignorar esta mensagem."
    )
    _deliver(message)


def send_verification(email: str, token: str) -> None:
    url = f"{settings.PUBLIC_APP_URL.rstrip('/')}/auth/verify#token={quote(token, safe='')}"
    message = EmailMessage()
    message["From"] = settings.SMTP_FROM
    message["To"] = email
    message["Subject"] = "Confirme seu e-mail no VesteAI"
    message.set_content(
        f"Confirme o acesso a este e-mail abrindo o link em até 30 minutos.\n\n{url}\n\n"
        "Se você não solicitou a confirmação, ignore esta mensagem."
    )
    _deliver(message)


def _deliver(message: EmailMessage) -> None:
    context = ssl.create_default_context()
    try:
        connection = (
            smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=12, context=context)
            if settings.SMTP_SECURITY == "ssl"
            else smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=12)
        )
        with connection:
            if settings.SMTP_SECURITY == "starttls":
                connection.starttls(context=context)
            if settings.SMTP_USER:
                connection.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            connection.send_message(message)
    except (OSError, smtplib.SMTPException, ValueError) as error:
        logger.error("account_email_failed", error=type(error).__name__)
