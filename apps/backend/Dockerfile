FROM golang:1.27.1-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
COPY migrations ./migrations
ARG FINANCE_CI_RESOURCE_MODE
RUN if [ "$FINANCE_CI_RESOURCE_MODE" = desktop ]; then export GOMAXPROCS=2 GOFLAGS=-p=2; fi; \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api && \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/migrate ./cmd/migrate

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /out/api /api
COPY --from=build /out/migrate /migrate
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/api"]
