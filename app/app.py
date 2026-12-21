import asyncio
from contextlib import asynccontextmanager
from secrets import token_hex

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.requests import ClientDisconnect

from . import ROOT
from .model_loader import MAX_BYTES, InvalidPhoto, Mode, Restorer


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.restorer = Restorer()
    app.state.slot = asyncio.Lock()
    yield


app = FastAPI(lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health():
    return {"status": "ok"}


async def read_photo(request: Request) -> bytes:
    # Request.stream avoids multipart parsers that spool large files to disk.
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "Choose a photo of 10 MB or less.")
        body.extend(chunk)
    if not body:
        raise HTTPException(400, "Choose a photo before processing.")
    return bytes(body)


def images_response(images: dict[str, bytes]) -> StreamingResponse:
    boundary = token_hex(24)

    async def parts():
        for name, data in images.items():
            yield (
                f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; '
                f'filename="{name}.png"\r\nContent-Type: image/png\r\n\r\n'
            ).encode()
            for offset in range(0, len(data), 65536):
                yield data[offset : offset + 65536]
            yield b"\r\n"
        yield f"--{boundary}--\r\n".encode()

    return StreamingResponse(
        parts(),
        media_type=f"multipart/form-data; boundary={boundary}",
        headers={"Cache-Control": "no-store"},
    )


@app.post("/api/restore")
async def restore(request: Request, mode: Mode = "both"):
    if request.app.state.slot.locked():
        raise HTTPException(
            503, "The server is processing another photo. Try again shortly.",
            headers={"Retry-After": "2"},
        )
    async with request.app.state.slot:
        try:
            async with asyncio.timeout(45):
                data = await read_photo(request)
        except TimeoutError:
            raise HTTPException(408, "Upload timed out. Check your connection and try again.") from None
        except ClientDisconnect:
            raise HTTPException(400, "Upload interrupted.") from None
        try:
            images = await run_in_threadpool(request.app.state.restorer.run, data, mode)
        except InvalidPhoto as error:
            raise HTTPException(422, str(error)) from None
        return images_response(images)


dist = ROOT / "app" / "frontend" / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True), name="website")
