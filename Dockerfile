FROM node:20-bookworm-slim AS web-build
WORKDIR /app/web

COPY web/package*.json ./
RUN npm ci

COPY web/ ./
RUN npm run build

FROM node:20-bookworm-slim AS runner
ENV NODE_ENV=production
WORKDIR /app

# Install Python and dependencies for image processing
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    libgl1-mesa-glx \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender-dev \
    && rm -rf /var/lib/apt/lists/*

# Create Python virtual environment and install dependencies
COPY requirements.txt ./
RUN python3 -m venv /app/.venv && \
    /app/.venv/bin/pip install --no-cache-dir -r requirements.txt

# Install Node.js server dependencies
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev

COPY server/ ./
COPY --from=web-build /app/web/dist ../web/dist
COPY web/public ../web/public

# Copy Python image processor
WORKDIR /app
COPY image_processor_api.py ./
COPY scan_and_mask.py ./

# Create data directories
RUN mkdir -p /app/server/data /app/artifacts /app/web/public/assets/user && \
    chown -R node:node /app

# Create startup script
RUN echo '#!/bin/bash\n\
cd /app && /app/.venv/bin/python image_processor_api.py &\n\
cd /app/server && node index.js\n' > /app/start.sh && chmod +x /app/start.sh

USER node

# Only expose the main server port - image processor runs internally
EXPOSE 4000
CMD ["/app/start.sh"]

