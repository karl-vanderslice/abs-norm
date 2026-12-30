{
  description = "abs-norm Audiobookshelf custom metadata provider";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = { self, nixpkgs, flake-utils }:
    flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = import nixpkgs { inherit system; };
        absNorm = pkgs.buildNpmPackage {
          pname = "abs-norm";
          version = "0.1.0";
          src = ./.;
          npmDepsHash = "sha256-1gl/wHJxsEQ4mKOJrOdaWYkZQCPMx8em7oIAAaUFQ88=";
          dontNpmBuild = true;
          dontConfigure = true;
          dontBuild = true;
          dontPatchShebangs = true;
          nodejs = pkgs.nodejs_22;
          nativeBuildInputs = [ pkgs.makeWrapper ];
          installPhase = ''
            runHook preInstall

            npm prune --omit=dev --no-save
            mkdir -p $out/lib/abs-norm $out/bin
            cp -r package.json src data node_modules $out/lib/abs-norm/
            { grep -rlZ -e '${pkgs.nodejs_22}/bin/node' $out/lib/abs-norm/node_modules || true; } \
              | xargs -0 -r sed -i 's|${pkgs.nodejs_22}/bin/node|${pkgs.nodejs-slim_22}/bin/node|g'

            makeWrapper ${pkgs.nodejs-slim_22}/bin/node $out/bin/abs-norm \
              --add-flags "$out/lib/abs-norm/src/server.js"

            runHook postInstall
          '';
        };

        containerImage = pkgs.dockerTools.buildLayeredImage {
          name = "abs-norm";
          tag = "nix";
          contents = [ absNorm pkgs.cacert ];
          config = {
            Cmd = [ "abs-norm" ];
            ExposedPorts = { "8042/tcp" = { }; };
            Env = [
              "PORT=8042"
              "PUBLIC_BASE_URL=http://localhost:8042"
            ];
          };
        };
      in {
        packages.default = absNorm;
        packages.abs-norm = absNorm;
        packages.containerImage = containerImage;

        apps.default = flake-utils.lib.mkApp { drv = absNorm; };
        apps.abs-norm = flake-utils.lib.mkApp { drv = absNorm; };

        devShells.default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs_22
            gnumake
            curl
            jq
            pre-commit
            docker-compose
            docker
          ];
        };
      });
}
