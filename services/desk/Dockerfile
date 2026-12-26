# Built from the services folder, because the desk service uses Market Lab's code beside it (docker-compose.yml).
FROM python:3.15-slim
WORKDIR /srv/hub/services/desk
COPY desk/requirements.txt ./
COPY market-lab/requirements.txt ../market-lab/
RUN pip install --no-cache-dir -r requirements.txt -r ../market-lab/requirements.txt
COPY market-lab ../market-lab
COPY desk ./
ENV HOST=0.0.0.0 PORT=8811
EXPOSE 8811
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["python", "-c", "import urllib.request as r; r.urlopen('http://127.0.0.1:8811/api/status', timeout=4)"]
CMD ["python", "-u", "app.py"]
