# R Statistics Service image. Build context is r-service/ (see README "Container").
# r2u installs CRAN packages as apt binaries, so nothing is compiled from source.
FROM rocker/r2u:24.04

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/*

# api.R finds its modules from its own --file path, so any WORKDIR works.
# /app matches the documented command `Rscript r-service/api.R`.
WORKDIR /app
COPY . /app/r-service

# Runs as root (apt needs it). Must exit 0 and print each package version.
RUN Rscript r-service/install_packages.R

# Unprivileged user. The service binds a port above 1024 and writes no files.
RUN useradd --system --no-create-home --shell /usr/sbin/nologin rservice
USER rservice

# R_SERVICE_HOST, R_SERVICE_PORT and R_SERVICE_TOKEN are set at run time.
# No EXPOSE and no published port: only other Compose services reach it.
CMD ["Rscript", "r-service/api.R"]
