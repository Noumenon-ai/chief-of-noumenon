"""Connection route selection and exact return-origin validation."""
from urllib.parse import urlsplit

from app.core.config import settings
from app.services import composio_service as service
from app.services.composio_client import ComposioError, TOOLKIT_SLUG
from app import composio_generic


def return_url(origin: str) -> str:
    try:
        parsed = urlsplit(origin)
        allowed = set(settings.FRONTEND_ORIGIN_LIST)
        if settings.OPEN_DOTS_PUBLIC_URL:
            public = urlsplit(settings.OPEN_DOTS_PUBLIC_URL)
            allowed.add(f"{public.scheme}://{public.netloc}")
        valid = (len(origin) <= 512 and not any(c.isspace() for c in origin)
                 and parsed.scheme in ('http', 'https') and parsed.hostname
                 and not parsed.username and not parsed.password
                 and not parsed.path and not parsed.query and not parsed.fragment
                 and origin in allowed)
        # Accessing port also rejects malformed ports.
        parsed.port
    except ValueError:
        valid = False
    if not valid:
        raise service.UserError(422, 'invalid_return_origin', 'Use a configured address for this installation.')
    return origin + '/apps/?connected=1'


async def route(db, owner_id, make_client, toolkit):
    if not TOOLKIT_SLUG.fullmatch(toolkit) or composio_generic.blocked_app(toolkit):
        raise service.UserError(422, 'unsupported_app', 'This app is unavailable.')
    record = await service.load(db, owner_id)
    if record is None:
        return {'route': 'setup', 'reason': 'key_required'}
    try:
        app = await make_client(record['api_key']).toolkit(toolkit)
    except ComposioError as error:
        if error.kind == 'not_found':
            return {'route': 'local', 'reason': 'not_available'}
        raise service._user_error(error) from None
    if not app.managed_auth or app.no_auth:
        return {'route': 'local', 'reason': 'no_auth' if app.no_auth else 'own_credentials'}
    return {'route': 'composio', 'reason': None}
