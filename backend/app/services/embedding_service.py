"""
Embedding service for Phase 4 Step 4.
Generates 384-dimensional vector embeddings using Gemini's lightweight embedding API
(gemini-embedding-001 with output_dimensionality=384) in production to stay well
within 512 MB RAM limits, with optional local SentenceTransformer fallback.
"""
import logging
import math
import threading
from typing import Any, List, Optional

from app.config import EMBEDDING_DIMENSION, EMBEDDING_MODEL_NAME, settings
from app.schemas.chunk import ChunkData

logger = logging.getLogger(__name__)

# Optional symbol exposed for lazy loading & unit-test patching without
# importing heavy torch/transformers packages at application startup.
SentenceTransformer: Any = None

# Module-level thread-safe singleton cache for optional local model
_model_lock = threading.Lock()
_cached_model: Optional[Any] = None

GEMINI_EMBEDDING_MODEL = "gemini-embedding-001"
GEMINI_MAX_BATCH_SIZE = 100


class EmbeddingError(Exception):
    """Raised when model loading or vector embedding generation fails."""
    pass


def _l2_normalize(vector: List[float]) -> List[float]:
    """Normalize a vector to unit L2 length."""
    norm = math.sqrt(sum(x * x for x in vector))
    if norm == 0.0:
        return vector
    return [x / norm for x in vector]


def _get_gemini_api_key() -> str:
    """Return configured Gemini/Google API key if present."""
    return (settings.GOOGLE_API_KEY or settings.GEMINI_API_KEY or "").strip()


def get_embedding_model(model_name: Optional[str] = None) -> Any:
    """
    Retrieve or initialize a cached SentenceTransformer singleton instance.
    Only imported lazily when local SentenceTransformer inference is explicitly used.

    Args:
        model_name: Optional custom model identifier; defaults to EMBEDDING_MODEL_NAME.

    Returns:
        SentenceTransformer instance.

    Raises:
        EmbeddingError: If sentence-transformers is unavailable or weights fail to load.
    """
    global _cached_model, SentenceTransformer

    target_model_name = model_name or EMBEDDING_MODEL_NAME

    if _cached_model is not None:
        return _cached_model

    with _model_lock:
        if _cached_model is not None:
            return _cached_model

        st_cls = SentenceTransformer
        if st_cls is None:
            try:
                from sentence_transformers import SentenceTransformer as ImportedST
                st_cls = ImportedST
            except ImportError as exc:
                raise EmbeddingError(
                    "Failed to load embedding model: sentence-transformers is not installed "
                    "and no Gemini API key is configured."
                ) from exc

        logger.info("Initializing SentenceTransformer singleton with model: %s", target_model_name)
        try:
            model = st_cls(target_model_name)
            _cached_model = model
            logger.info("SentenceTransformer model successfully loaded: %s", target_model_name)
            return _cached_model
        except Exception as exc:
            logger.error("Failed to load SentenceTransformer model '%s': %s", target_model_name, exc)
            raise EmbeddingError(f"Failed to load embedding model '{target_model_name}': {str(exc)}") from exc


def _generate_gemini_embeddings(texts: List[str], batch_size: int = 32) -> List[List[float]]:
    """Generate L2-normalized 384-dimensional embeddings via Google Gemini API."""
    api_key = _get_gemini_api_key()
    if not api_key:
        raise EmbeddingError("GOOGLE_API_KEY or GEMINI_API_KEY is required for API embeddings.")

    try:
        from google import genai
        from google.genai import types
    except ImportError as exc:
        raise EmbeddingError(f"google-genai package is not installed: {exc}") from exc

    client = genai.Client(api_key=api_key)
    effective_batch_size = max(1, min(batch_size, GEMINI_MAX_BATCH_SIZE))
    embeddings_list: List[List[float]] = []

    try:
        for start in range(0, len(texts), effective_batch_size):
            batch = texts[start : start + effective_batch_size]
            response = client.models.embed_content(
                model=GEMINI_EMBEDDING_MODEL,
                contents=batch,
                config=types.EmbedContentConfig(output_dimensionality=EMBEDDING_DIMENSION),
            )
            batch_embeddings = getattr(response, "embeddings", None) or []
            if len(batch_embeddings) != len(batch):
                raise EmbeddingError(
                    f"Embedding count mismatch: expected {len(batch)}, got {len(batch_embeddings)}."
                )
            for idx, item in enumerate(batch_embeddings):
                vector = _l2_normalize([float(x) for x in item.values])
                actual_dim = len(vector)
                if actual_dim != EMBEDDING_DIMENSION:
                    raise EmbeddingError(
                        f"Embedding dimension mismatch at index {start + idx}: "
                        f"expected {EMBEDDING_DIMENSION}, got {actual_dim}."
                    )
                embeddings_list.append(vector)
    except EmbeddingError:
        raise
    except Exception as exc:
        logger.error("Gemini embedding generation failed for %d items: %s", len(texts), exc)
        raise EmbeddingError(f"Failed to generate embeddings: {str(exc)}") from exc

    return embeddings_list


def generate_embedding(text: str, model: Optional[Any] = None) -> List[float]:
    """
    Generate a 384-dimensional embedding for a single text string.

    Args:
        text: Input string to embed.
        model: Optional pre-loaded model instance.

    Returns:
        List of floats with length equal to EMBEDDING_DIMENSION (384).

    Raises:
        EmbeddingError: On empty input, inference failure, or dimension mismatch.
    """
    clean_text = (text or "").strip()
    if not clean_text:
        raise EmbeddingError("Cannot generate embedding for empty or whitespace-only text.")

    batch_result = generate_embeddings([clean_text], model=model, batch_size=1)
    return batch_result[0]


def generate_embeddings(
    texts: List[str],
    batch_size: int = 32,
    model: Optional[Any] = None,
) -> List[List[float]]:
    """
    Generate 384-dimensional vector embeddings for multiple text strings in batches.

    Uses an explicitly passed model if provided, otherwise uses the lightweight
    Gemini Embedding API when a Gemini API key is configured, falling back to
    local SentenceTransformer only if no API key is present.
    """
    if not texts:
        return []

    if model is None and _get_gemini_api_key():
        return _generate_gemini_embeddings(texts, batch_size=batch_size)

    transformer = model or get_embedding_model()

    try:
        embeddings_array = transformer.encode(
            texts,
            batch_size=batch_size,
            show_progress_bar=False,
            convert_to_numpy=True,
            normalize_embeddings=True,
        )
    except Exception as exc:
        logger.error("Embedding generation failed for batch of %d items: %s", len(texts), exc)
        raise EmbeddingError(f"Failed to generate embeddings: {str(exc)}") from exc

    embeddings_list: List[List[float]] = []
    for idx, vec in enumerate(embeddings_array):
        vector = [float(x) for x in vec]
        actual_dim = len(vector)
        if actual_dim != EMBEDDING_DIMENSION:
            raise EmbeddingError(
                f"Embedding dimension mismatch at index {idx}: expected {EMBEDDING_DIMENSION}, got {actual_dim}."
            )
        embeddings_list.append(vector)

    return embeddings_list


def embed_chunks(
    chunks: List[ChunkData],
    batch_size: int = 32,
    model: Optional[Any] = None,
) -> List[ChunkData]:
    """
    Enrich a list of ChunkData instances with their corresponding vector embeddings.
    Embeddings are computed in batches. Does NOT store records in PostgreSQL.
    """
    if not chunks:
        return []

    texts = [chunk.content for chunk in chunks]
    vectors = generate_embeddings(texts, batch_size=batch_size, model=model)

    for chunk, vector in zip(chunks, vectors):
        chunk.embedding = vector

    logger.info("Successfully generated embeddings for %d chunks", len(chunks))
    return chunks
