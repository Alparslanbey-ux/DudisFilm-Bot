import os
import logging
import asyncio
import tempfile
import shutil
from typing import Dict, Any

from dotenv import load_dotenv
from telegram import Update, InlineKeyboardButton, InlineKeyboardMarkup
from telegram.constants import ChatAction
from telegram.ext import Application, CommandHandler, ContextTypes

import yt_dlp


logging.basicConfig(
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    level=logging.INFO,
)
logger = logging.getLogger(__name__)


def get_bot_token() -> str:
    # Load from .env if present, fall back to environment
    try:
        load_dotenv(override=False)
    except Exception:
        pass
    token = os.getenv("BOT_TOKEN", "").strip()
    return token


def download_youtube_audio(query: str) -> Dict[str, Any]:
    """
    Search on YouTube and download the best audio as MP3.
    Returns dictionary with file_path, title, uploader, duration, webpage_url, temp_dir.
    """
    temp_dir = tempfile.mkdtemp(prefix="ytmp3_")

    # 1) Search
    search_opts = {
        "quiet": True,
        "no_warnings": True,
        "default_search": "ytsearch",
        "noplaylist": True,
    }
    with yt_dlp.YoutubeDL(search_opts) as ydl:
        search_result = ydl.extract_info(f"ytsearch1:{query}", download=False)
    if not search_result or not search_result.get("entries"):
        raise ValueError("Aradığınız şarkı bulunamadı.")

    video = search_result["entries"][0]
    url = video.get("webpage_url") or video.get("url")
    if not url:
        raise ValueError("Geçersiz video sonucu.")

    # 2) Download as MP3
    outtmpl = os.path.join(temp_dir, "%(title)s [%(id)s].%(ext)s")
    dl_opts = {
        "format": "bestaudio/best",
        "outtmpl": outtmpl,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": "192",
            },
        ],
    }

    with yt_dlp.YoutubeDL(dl_opts) as ydl:
        info = ydl.extract_info(url, download=True)
        pre_filename = ydl.prepare_filename(info)  # before post-processing extension

    base, _ = os.path.splitext(pre_filename)
    mp3_path = base + ".mp3"

    if not os.path.exists(mp3_path):
        # Fallback: try to find any mp3 in temp_dir
        for name in os.listdir(temp_dir):
            if name.lower().endswith(".mp3"):
                mp3_path = os.path.join(temp_dir, name)
                break

    if not os.path.exists(mp3_path):
        raise RuntimeError("MP3 dosyası oluşturulamadı. Lütfen daha sonra tekrar deneyin.")

    return {
        "file_path": mp3_path,
        "title": info.get("title"),
        "uploader": info.get("artist") or info.get("uploader") or info.get("channel"),
        "duration": info.get("duration"),
        "webpage_url": info.get("webpage_url") or url,
        "temp_dir": temp_dir,
    }


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    text = (
        "Merhaba!\n\n"
        "Bir şarkı indirmek için şu komutu kullan:\n"
        "/indir <şarkı adı>\n\n"
        "Örnek: /indir Sezen Aksu Gülümse"
    )

    keyboard = [
        [
            InlineKeyboardButton("Destek", url="https://t.me/Dudisbilgilendirme"),
            InlineKeyboardButton("Sahip", url="https://t.me/Neyebakiyonalo"),
        ]
    ]
    reply_markup = InlineKeyboardMarkup(keyboard)

    if update.message:
        await update.message.reply_text(text, reply_markup=reply_markup)


async def indir(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message:
        return

    query = " ".join(context.args).strip() if context.args else ""
    if not query:
        await update.message.reply_text("Kullanım: /indir <şarkı adı>")
        return

    status_msg = await update.message.reply_text(f"Aranıyor: {query}")

    try:
        result = await asyncio.to_thread(download_youtube_audio, query)
    except Exception as e:
        logger.exception("İndirme hatası: %s", e)
        try:
            await status_msg.edit_text("Bir hata oluştu. Lütfen daha sonra tekrar deneyin.")
        except Exception:
            pass
        return

    try:
        await status_msg.edit_text("Gönderiliyor...")
    except Exception:
        pass

    try:
        await context.bot.send_chat_action(chat_id=update.effective_chat.id, action=ChatAction.UPLOAD_AUDIO)
        file_path = result["file_path"]
        title = result.get("title") or query
        performer = result.get("uploader") or "YouTube"
        duration = result.get("duration")
        caption = f"{title}\nKaynak: {result.get('webpage_url', '')}".strip()

        with open(file_path, "rb") as f:
            await update.message.reply_audio(
                audio=f,
                title=title,
                performer=performer,
                duration=duration,
                caption=caption,
            )

        try:
            await status_msg.delete()
        except Exception:
            pass

    except Exception as e:
        logger.exception("Gönderim hatası: %s", e)
        try:
            await status_msg.edit_text("Dosya gönderilemedi. Lütfen tekrar deneyin.")
        except Exception:
            pass
    finally:
        temp_dir = result.get("temp_dir")
        if temp_dir:
            try:
                shutil.rmtree(temp_dir, ignore_errors=True)
            except Exception:
                pass


def main() -> None:
    token = get_bot_token()
    if not token:
        logger.error("BOT_TOKEN bulunamadı. .env dosyasına veya ortama ekleyin.")
        print("Lütfen BOT_TOKEN değerini .env dosyasına veya ortama ekleyin.")
        return

    application = Application.builder().token(token).build()

    application.add_handler(CommandHandler("start", start))
    application.add_handler(CommandHandler("indir", indir))

    logger.info("Bot başlatılıyor...")
    application.run_polling(allowed_updates=None)


if __name__ == "__main__":
    main()
